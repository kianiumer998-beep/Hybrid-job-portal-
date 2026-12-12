import { Router } from 'express';
import { Database } from '../db/database';
import { UserRepository, AuditRepository, NotificationRepository, FeatureFlagsRepository } from '../db/repositories';
import { 
  hashPassword, 
  verifyPassword, 
  createToken, 
  requireAuth,
  requireAdminPermission,
  getPermissionsForRole
} from '../auth/authManager';
import { deliverChannelMessageWithDetails } from '../services/communicationDeliveryService';

export const authRouter = Router();

const ADMIN_ROLES = [
  'Super Admin',
  'Admin',
  'Job Moderator',
  'Scraper Manager',
  'Payment Manager',
  'Finance Manager',
  'SEO Manager',
  'Advertisement Manager'
];

// In-memory brute-force protection / rate limiter for admin and auth endpoints
const loginAttempts = new Map<string, { count: number; firstAttempt: number; lockedUntil?: number }>();
const MAX_ATTEMPTS = 10; // Max failed attempts before temporary lockout
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes window
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes lockout

function checkRateLimit(ip: string): { blocked: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return { blocked: false };

  if (entry.lockedUntil && now < entry.lockedUntil) {
    return { blocked: true, retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000) };
  }

  if (now - entry.firstAttempt > WINDOW_MS) {
    loginAttempts.delete(ip);
    return { blocked: false };
  }

  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = now + LOCKOUT_MS;
    return { blocked: true, retryAfterSeconds: Math.ceil(LOCKOUT_MS / 1000) };
  }

  return { blocked: false };
}

function recordFailedAttempt(ip: string) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || (now - entry.firstAttempt > WINDOW_MS)) {
    loginAttempts.set(ip, { count: 1, firstAttempt: now });
  } else {
    entry.count += 1;
    if (entry.count >= MAX_ATTEMPTS) {
      entry.lockedUntil = now + LOCKOUT_MS;
    }
  }
}

function clearAttempts(ip: string) {
  loginAttempts.delete(ip);
}

function getRequestIp(req: any): string | undefined {
  const candidate = typeof req?.ip === 'string'
    ? req.ip
    : typeof req?.socket?.remoteAddress === 'string'
      ? req.socket.remoteAddress
      : '';
  const normalized = candidate.trim().replace(/^::ffff:/i, '');
  return normalized && normalized !== 'unknown-client' ? normalized : undefined;
}

async function recordFailedLoginAudit(
  req: any,
  action: string,
  attemptedEmail: string,
  reason: string
): Promise<void> {
  const ip = getRequestIp(req);
  await AuditRepository.addAfterPrimaryOperation({
    user: 'Unverified Login',
    role: 'Anonymous',
    action,
    target: attemptedEmail || 'Unknown account',
    status: 'Error',
    ...(ip ? { ip, ipAddress: ip } : {}),
    details: { reason, source: 'Authentication Security Monitor' }
  }, 'POST /api/auth/login security event');
}

// Dedicated in-memory rate limiter exclusively for POST /api/auth/register
const registerAttempts = new Map<string, { count: number; firstAttempt: number; lockedUntil?: number }>();
const REGISTER_MAX_ATTEMPTS = 5; // Max registration attempts per window
const REGISTER_WINDOW_MS = 15 * 60 * 1000; // 15 minutes window

function checkAndRecordRegisterRateLimit(ip: string): { blocked: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const entry = registerAttempts.get(ip);

  if (entry) {
    if (entry.lockedUntil && now < entry.lockedUntil) {
      return { blocked: true, retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000) };
    }

    if (now - entry.firstAttempt > REGISTER_WINDOW_MS) {
      registerAttempts.set(ip, { count: 1, firstAttempt: now });
      return { blocked: false };
    }

    if (entry.count >= REGISTER_MAX_ATTEMPTS) {
      const remainingMs = Math.max(1000, REGISTER_WINDOW_MS - (now - entry.firstAttempt));
      entry.lockedUntil = now + remainingMs;
      return { blocked: true, retryAfterSeconds: Math.ceil(remainingMs / 1000) };
    }

    entry.count += 1;
    if (entry.count >= REGISTER_MAX_ATTEMPTS) {
      entry.lockedUntil = entry.firstAttempt + REGISTER_WINDOW_MS;
    }
    return { blocked: false };
  }

  registerAttempts.set(ip, { count: 1, firstAttempt: now });
  return { blocked: false };
}

// 1. User Registration (Public - Admin roles strictly blocked)
authRouter.post('/register', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkAndRecordRegisterRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many registration attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`,
        retryAfterSeconds: rateCheck.retryAfterSeconds || 60
      });
    }

    const { name, email, password, role, phone, companyName } = req.body || {};

    const cleanName = (name || '').toString().trim();
    const cleanEmail = (email || '').toString().toLowerCase().trim();
    const rawPassword = (password || '').toString();

    if (!cleanName || !cleanEmail || !rawPassword) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required.' });
    }

    if (rawPassword.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters.' });
    }

    const existing = await UserRepository.getByEmailAsync(cleanEmail);
    if (existing) {
      return res.status(409).json({ success: false, message: 'An account with this email address already exists.' });
    }

    const { hash, salt } = hashPassword(rawPassword);

    const requestedRole = (role || '').toString().trim();
    const safeRegistrationRole = ADMIN_ROLES.includes(requestedRole) ? 'Job Seeker' : (requestedRole || 'Job Seeker');

    const newUser = await UserRepository.createAsync({
      name: cleanName,
      email: cleanEmail,
      passwordHash: hash,
      salt,
      role: safeRegistrationRole,
      phone: (phone || '').toString().trim(),
      smsAlertsEnabled: req.body?.smsAlertsEnabled === true,
      ...(req.body?.smsAlertsEnabled === true ? { smsAlertsConsentAt: new Date().toISOString(), smsAlertsConsentSource: 'registration' } : {}),
      companyName: (companyName || '').toString().trim(),
      plan: 'Free',
      walletBalance: 0,
      membershipStatus: 'Active',
      autoRenew: false
    });

    // Welcome notification and optional channel messages use a stable event ID to prevent duplicates.
    try {
      const welcomeEventId = `welcome-registration:${String(newUser.id)}`;
      await NotificationRepository.createAsync({
        userId: String(newUser.id),
        title: 'Welcome to CareerPak',
        message: 'Your account is ready. Complete your profile and set your job preferences to receive relevant opportunities.',
        type: 'success',
        channel: 'in-app',
        eventId: welcomeEventId,
        idempotencyKey: welcomeEventId
      }, 'System - User Registration');
      void (async () => {
        try {
          const flags = await FeatureFlagsRepository.getFlags();
          if (flags.enableEmailAlerts === true && String(newUser.email || '').trim()) {
            await deliverChannelMessageWithDetails(
              newUser, 'email', 'Welcome to CareerPak',
              'Welcome! Your account is ready. Complete your profile and set your job preferences to discover relevant opportunities.',
              welcomeEventId + ':email'
            );
          }
          if (newUser.smsAlertsEnabled === true && flags.enableSmsAlerts === true && String(newUser.phone || '').trim()) {
            await deliverChannelMessageWithDetails(
              newUser, 'sms', 'Welcome to CareerPak',
              'Welcome! Your CareerPak account is ready. Manage your SMS preferences anytime from your account settings. Reply STOP to opt out.',
              welcomeEventId + ':sms'
            );
          }
        } catch (deliveryError: any) {
          console.warn('[Welcome Message] Optional delivery failed:', deliveryError?.message || deliveryError);
        }
      })();
    } catch (welcomeError: any) {
      console.warn('[Welcome Notification] Could not create in-app welcome:', welcomeError?.message || welcomeError);
    }

    const token = createToken({
      userId: newUser.id,
      email: newUser.email,
      name: newUser.name,
      role: newUser.role
    });

    const { passwordHash, salt: _, password: _p, ...safeUser } = newUser;

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: safeUser.name,
      role: safeUser.role,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'User Registered',
      target: safeUser.email,
      status: 'Success'
    }, 'POST /api/auth/register');

    try {
      const adminRegisterEventId = `admin-user-reg-${newUser.id}`;
      await NotificationRepository.createAsync({
        userId: 'admin',
        forAdmin: true,
        recipientRole: 'admin',
        title: `New User Registration: ${safeUser.name}`,
        message: `${safeUser.name} (${safeUser.email}) joined as ${safeUser.role}.`,
        type: 'info',
        channel: 'in-app',
        eventId: adminRegisterEventId,
        idempotencyKey: adminRegisterEventId,
        metadata: {
          actionType: 'view_users',
          actionLabel: 'View Users',
          actionTab: 'user-audit',
          targetId: newUser.id,
          userId: newUser.id,
          userName: safeUser.name,
          userEmail: safeUser.email
        }
      }, 'System - User Management');
    } catch (adminRegErr) {
      console.error('[Admin Notification Register Error]:', adminRegErr);
    }

    res.status(201).json({
      success: true,
      message: 'Account created successfully!',
      token,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Internal registration error' });
  }
});

// 2. User Login
authRouter.post('/login', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many failed login attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`
      });
    }

    const { email, password } = req.body || {};
    const cleanEmail = (email || '').toString().toLowerCase().trim();
    const rawPassword = (password || '').toString();

    if (!cleanEmail || !rawPassword) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const user = await UserRepository.getByEmailAsync(cleanEmail);
    if (!user) {
      recordFailedAttempt(ip);
      await recordFailedLoginAudit(req, 'Failed Login Attempt', cleanEmail, 'Invalid credentials');
      return res.status(401).json({ success: false, message: 'Invalid email address or password.' });
    }

    let isValid = false;
    if (user.passwordHash && user.salt) {
      isValid = verifyPassword(rawPassword, user.passwordHash, user.salt);
    }

    if (!isValid) {
      recordFailedAttempt(ip);
      await recordFailedLoginAudit(req, 'Failed Login Attempt', cleanEmail, 'Invalid credentials');
      return res.status(401).json({ success: false, message: 'Invalid email address or password.' });
    }

    clearAttempts(ip);

    const token = createToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    });

    const { passwordHash, salt, password: _, ...safeUser } = user;

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: safeUser.name,
      role: safeUser.role,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'User Login',
      target: safeUser.email,
      status: 'Success'
    }, 'POST /api/auth/login');

    res.json({
      success: true,
      message: 'Login successful!',
      token,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Login error' });
  }
});

// 3. Admin Login (Requires real administrative account email & password)
authRouter.post('/admin-login', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many failed login attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`
      });
    }

    const { email, password, passkey } = req.body || {};
    const adminEmail = (email || 'admin@jobportal.com').toString().trim().toLowerCase();
    const adminPassword = (password || passkey || '').toString();

    if (!adminPassword) {
      return res.status(400).json({ success: false, message: 'Admin email and password are required.' });
    }

    // Locate administrative account in authoritative store
    const user = await UserRepository.getByEmailAsync(adminEmail);

    if (!user || !ADMIN_ROLES.includes(user.role)) {
      recordFailedAttempt(ip);
      await recordFailedLoginAudit(req, 'Failed Admin Login Attempt', adminEmail, 'Invalid administrative credentials');
      return res.status(401).json({
        success: false,
        message: 'Invalid administrative credentials.'
      });
    }

    // Verify password strictly against stored hash and salt
    let isValid = false;
    if (user.passwordHash && user.salt) {
      isValid = verifyPassword(adminPassword, user.passwordHash, user.salt);
    }

    if (!isValid) {
      recordFailedAttempt(ip);
      await recordFailedLoginAudit(req, 'Failed Admin Login Attempt', adminEmail, 'Invalid administrative credentials');
      return res.status(401).json({
        success: false,
        message: 'Invalid administrative credentials.'
      });
    }

    // Successful login: reset brute-force counter
    clearAttempts(ip);

    const resolvedPermissions = getPermissionsForRole(user.role);
    const token = createToken({
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      permissions: resolvedPermissions
    }, 168);

    const { passwordHash: _ph, salt: _s, password: _p, ...safeUser } = user;
    safeUser.permissions = resolvedPermissions;

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: safeUser.name,
      role: safeUser.role,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'Admin Panel Authenticated',
      target: 'System Management Suite',
      status: 'Success'
    }, 'POST /api/auth/admin-login');

    return res.json({
      success: true,
      message: 'Admin access authorized successfully.',
      token,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: 'Admin authentication error.' });
  }
});

// 4. Change Password (Authenticated user - Admin or Member)
authRouter.post('/change-password', requireAuth, async (req: any, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many failed attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`
      });
    }

    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const { currentPassword, newPassword } = req.body || {};
    const rawCurrent = (currentPassword || '').toString();
    const rawNew = (newPassword || '').toString();

    if (!rawCurrent || !rawNew) {
      return res.status(400).json({ success: false, message: 'Current password and new password are required.' });
    }

    if (rawNew.length < 8) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters.' });
    }

    const user = await UserRepository.getByIdAsync(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User record not found.' });
    }

    let isCurrentValid = false;
    if (user.passwordHash && user.salt) {
      isCurrentValid = verifyPassword(rawCurrent, user.passwordHash, user.salt);
    }

    if (!isCurrentValid) {
      recordFailedAttempt(ip);
      return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
    }

    clearAttempts(ip);

    // Hash new password securely
    const { hash: newHash, salt: newSalt } = hashPassword(rawNew);

    const updatedUser = await UserRepository.updateAsync(user.id, {
      passwordHash: newHash,
      salt: newSalt,
      password: null,
      updatedAt: new Date().toISOString()
    });

    if (!updatedUser) {
      return res.status(500).json({ success: false, message: 'Failed to update password.' });
    }

    // Generate a fresh signed token
    const resolvedPermissions = getPermissionsForRole(updatedUser.role);
    const freshToken = createToken({
      userId: updatedUser.id,
      email: updatedUser.email,
      name: updatedUser.name,
      role: updatedUser.role,
      permissions: resolvedPermissions
    }, ADMIN_ROLES.includes(updatedUser.role) ? 168 : 72);

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: updatedUser.name,
      role: updatedUser.role,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'Password Changed',
      target: updatedUser.email,
      status: 'Success'
    }, 'POST /api/auth/change-password');

    const { passwordHash: _ph, salt: _s, password: _p, ...safeUser } = updatedUser;

    return res.json({
      success: true,
      message: 'Password changed successfully.',
      token: freshToken,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Error updating password.' });
  }
});

// 5. Admin Bootstrap (Controlled one-time bootstrap via environment key)
authRouter.post('/admin-bootstrap', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
    const rateCheck = checkRateLimit(ip);
    if (rateCheck.blocked) {
      return res.status(429).json({
        success: false,
        message: `Too many failed attempts. Please try again in ${rateCheck.retryAfterSeconds || 60} seconds.`
      });
    }

    const isEnabled = process.env.ADMIN_BOOTSTRAP_ENABLED === 'true';
    if (!isEnabled) {
      return res.status(403).json({
        success: false,
        message: 'Admin bootstrap is disabled. Set ADMIN_BOOTSTRAP_ENABLED=true in environment variables to enable.'
      });
    }

    const envKey = (process.env.ADMIN_BOOTSTRAP_KEY || '').trim();
    if (!envKey) {
      return res.status(403).json({
        success: false,
        message: 'ADMIN_BOOTSTRAP_KEY is not configured in server environment.'
      });
    }

    const requestKey = (req.headers['x-bootstrap-key'] || req.body?.bootstrapKey || '').toString().trim();
    if (requestKey !== envKey) {
      recordFailedAttempt(ip);
      return res.status(401).json({ success: false, message: 'Invalid bootstrap key.' });
    }

    clearAttempts(ip);

    const bootstrapEmail = (process.env.ADMIN_BOOTSTRAP_EMAIL || req.body?.email || 'admin@jobportal.com').toString().trim().toLowerCase();
    const bootstrapPassword = (process.env.ADMIN_BOOTSTRAP_PASSWORD || req.body?.password || '').toString().trim();
    const bootstrapName = (process.env.ADMIN_BOOTSTRAP_NAME || req.body?.name || 'Super Administrator').toString().trim();

    if (!bootstrapPassword || bootstrapPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'Valid bootstrap password (min 8 characters) must be configured via ADMIN_BOOTSTRAP_PASSWORD or request body.'
      });
    }

    const { hash, salt } = hashPassword(bootstrapPassword);

    const existingAdmin = await UserRepository.getByEmailAsync(bootstrapEmail);

    let finalAdmin: any;
    if (existingAdmin) {
      finalAdmin = await UserRepository.updateAsync(existingAdmin.id, {
        name: bootstrapName || existingAdmin.name,
        role: 'Super Admin',
        passwordHash: hash,
        salt,
        password: null,
        permissions: ['all'],
        membershipStatus: 'Active',
        updatedAt: new Date().toISOString()
      });
    } else {
      finalAdmin = await UserRepository.createAsync({
        name: bootstrapName,
        email: bootstrapEmail,
        role: 'Super Admin',
        passwordHash: hash,
        salt,
        permissions: ['all'],
        membershipStatus: 'Active',
        plan: 'Premium',
        walletBalance: 100000
      });
    }

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: 'System Bootstrap',
      role: 'Super Admin',
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'Admin Account Bootstrapped',
      target: bootstrapEmail,
      status: 'Success'
    }, 'POST /api/auth/admin-bootstrap');

    const { passwordHash: _ph, salt: _s, password: _p, ...safeUser } = finalAdmin;

    return res.json({
      success: true,
      message: 'Super Admin account successfully bootstrapped! Disable ADMIN_BOOTSTRAP_ENABLED in production.',
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Bootstrap failed.' });
  }
});

// 6. Current Authenticated User Session
authRouter.get('/me', requireAuth, async (req: any, res) => {
  try {
    const user = await UserRepository.getByIdAsync(req.user.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User record not found.' });
    }

    const { passwordHash, salt, password, ...safeUser } = user;
    safeUser.permissions = getPermissionsForRole(user.role);
    res.json({ success: true, user: safeUser });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'Session error' });
  }
});

// 7. Admin Role Management (Requires users.manage; restricted to Super Admin / Admin)
const VALID_ASSIGNABLE_ROLES = [
  'Job Seeker',
  'Employer',
  'Job Moderator',
  'Scraper Manager',
  'Payment Manager',
  'Finance Manager',
  'SEO Manager',
  'Advertisement Manager',
  'Admin',
  'Super Admin'
];

authRouter.patch('/users/:id/role', requireAdminPermission('users.manage'), async (req: any, res) => {
  try {
    const targetUserId = (req.params.id || '').toString().trim();
    const newRole = (req.body?.role || '').toString().trim();

    if (!targetUserId || !newRole) {
      return res.status(400).json({ success: false, message: 'Target user ID and role are required.' });
    }

    if (!VALID_ASSIGNABLE_ROLES.includes(newRole)) {
      return res.status(400).json({ success: false, message: `Invalid role '${newRole}'.` });
    }

    const actorId = (req.user?.userId || req.user?.id || '').toString().trim();
    const updatedPermissions = getPermissionsForRole(newRole);

    const mutation = await UserRepository.updateRoleWithLastSuperAdminGuard({
      targetUserId,
      newRole,
      actorId,
      actorRoleFallback: req.user?.role,
      newPermissions: updatedPermissions
    });

    if (!mutation.ok || !mutation.user) {
      return res.status(mutation.status).json({
        success: false,
        message: mutation.message
      });
    }

    const updatedUser = mutation.user;
    const oldRole = mutation.oldRole || 'Job Seeker';
    const actorRole = mutation.actorRole || req.user?.role;

    const auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: mutation.actor?.name || req.user?.name || req.user?.email || 'Administrator',
      role: actorRole,
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'User Role Updated',
      target: `${updatedUser.email} (${oldRole} -> ${newRole})`,
      status: 'Success',
      metadata: {
        actorId,
        actorRole,
        targetUserId: updatedUser.id,
        targetUserEmail: updatedUser.email,
        oldRole,
        newRole,
        permissions: updatedPermissions
      }
    }, 'PATCH /api/auth/users/:id/role');

    const { passwordHash, salt, password, ...safeUser } = updatedUser;
    safeUser.permissions = updatedPermissions;

    return res.json({
      success: true,
      message: `Role for ${safeUser.name || safeUser.email} updated from '${oldRole}' to '${newRole}'.`,
      user: safeUser,
      ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message || 'Error updating user role.' });
  }
});

// 7. Logout
authRouter.post('/logout', async (req: any, res) => {
  let auditOutcome: { persisted: boolean; auditWarning?: string } = { persisted: true };
  if (req.user) {
    auditOutcome = await AuditRepository.addAfterPrimaryOperation({
      user: req.user.name || 'User',
      role: req.user.role || 'Member',
      ...(getRequestIp(req) ? { ip: getRequestIp(req), ipAddress: getRequestIp(req) } : {}),
      action: 'Session Logged Out',
      target: req.user.email || 'App Client',
      status: 'Success'
    }, 'POST /api/auth/logout');
  }
  res.json({
    success: true,
    message: 'Logged out successfully.',
    ...(auditOutcome.persisted ? {} : { auditPersisted: false, auditWarning: auditOutcome.auditWarning })
  });
});
