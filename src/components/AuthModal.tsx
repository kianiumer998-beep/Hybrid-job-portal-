import React, { useState, useEffect } from 'react';
import { UserAccount, UserRole, CustomFormField } from '../types/job';
import { User, Mail, Lock, Phone, X, CheckCircle, AlertCircle, Loader2, Sparkles } from 'lucide-react';
import { api } from '../services/api';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: UserAccount) => void;
  customFormFields: CustomFormField[];
  existingUsers?: UserAccount[];
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
  customFormFields
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [role, setRole] = useState<UserRole>('Job Seeker');

  // Form State
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [dynamicValues, setDynamicValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [modalSettings, setModalSettings] = useState<any>(null);
  const [phoneOtpMode, setPhoneOtpMode] = useState<'required' | 'optional' | 'disabled'>('optional');
  const [smsConsentPolicy, setSmsConsentPolicy] = useState<{ registrationEnabled: boolean; requireChoice: boolean; consentText: string; version: string } | null>(null);
  const [smsAlertsEnabled, setSmsAlertsEnabled] = useState(false);
  const [communicationConsentPolicy, setCommunicationConsentPolicy] = useState<any>(null);
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState(false);
  const [whatsappAlertsEnabled, setWhatsappAlertsEnabled] = useState(false);
  const [emailConsentChoiceMade, setEmailConsentChoiceMade] = useState(false);
  const [whatsappConsentChoiceMade, setWhatsappConsentChoiceMade] = useState(false);
  const [smsConsentChoiceMade, setSmsConsentChoiceMade] = useState(false);
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [phoneVerificationToken, setPhoneVerificationToken] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpNotice, setOtpNotice] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);

  const registrationOtpPayload = () => ({ name: name.trim(), email: email.trim().toLowerCase(), password: password.trim(), phone: phone.trim(), role, companyName: companyName.trim() });
  const clearPhoneVerification = () => { setOtpChallengeId(''); setOtpCode(''); setPhoneVerificationToken(''); setOtpNotice(''); setOtpCooldown(0); };

  useEffect(() => {
    if (isOpen) {
      api.auth.getPhoneOtpMode().then((res) => { if (res?.success && res.mode) setPhoneOtpMode(res.mode); }).catch(() => {});
      api.auth.getSmsConsentPolicy().then((res) => { if (res?.success && res.policy) setSmsConsentPolicy(res.policy); }).catch(() => {});
      api.auth.getCommunicationConsentPolicy().then((res) => { if (res?.success && res.policy) setCommunicationConsentPolicy(res.policy); }).catch(() => {});
      api.applySettings.get().then((res) => {
        if (res && res.success && res.settings?.modalSettings) {
          setModalSettings(res.settings.modalSettings);
        }
      }).catch(() => {});
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => setOtpCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  if (!isOpen) return null;

  const handleDynamicChange = (fieldId: string, val: string) => {
    setDynamicValues(prev => ({ ...prev, [fieldId]: val }));
  };

  const handleSendPhoneOtp = async () => {
    setErrorMessage(null);
    const payload = registrationOtpPayload();
    if (!payload.name || !payload.email || payload.password.length < 8 || !payload.phone) {
      setErrorMessage('OTP bhejne se pehle name, valid email, 8-character password aur phone number enter karein.');
      return;
    }
    setOtpBusy(true);
    try {
      const result = await api.auth.sendPhoneOtp({ phone: payload.phone, registration: payload });
      if (!result?.success || !result.challengeId) throw new Error(result?.message || 'OTP send nahi ho saka.');
      setOtpChallengeId(result.challengeId);
      setPhoneVerificationToken('');
      setOtpCode('');
      setOtpCooldown(Number(result.retryAfterSeconds || 60));
      setOtpNotice('Verification code SMS ke zariye bhej diya gaya hai.');
    } catch (error: any) {
      setErrorMessage(error?.message || 'OTP send nahi ho saka.');
    } finally { setOtpBusy(false); }
  };

  const handleVerifyPhoneOtp = async () => {
    if (!otpChallengeId || !/^\\d{6}$/.test(otpCode.trim())) { setErrorMessage('6-digit verification code enter karein.'); return; }
    setOtpBusy(true);
    setErrorMessage(null);
    try {
      const result = await api.auth.verifyPhoneOtp({ challengeId: otpChallengeId, phone: phone.trim(), code: otpCode.trim(), registration: registrationOtpPayload() });
      if (!result?.success || !result.verificationToken) throw new Error(result?.message || 'Phone verification failed.');
      setPhoneVerificationToken(result.verificationToken);
      setOtpNotice('Phone number successfully verified.');
    } catch (error: any) { setErrorMessage(error?.message || 'Phone verification failed.'); }
    finally { setOtpBusy(false); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();

    if (!cleanEmail || !cleanPassword) {
      setErrorMessage('Please provide both email address and password.');
      return;
    }

    setLoading(true);

    try {
      if (mode === 'login') {
        const res = await api.auth.login({ email: cleanEmail, password: cleanPassword });
        if (res && res.success && res.user && res.token) {
          try {
            localStorage.setItem('hybrid_auth_token', res.token);
            localStorage.removeItem('hybrid_current_user');
          } catch {}
          onLoginSuccess(res.user);
          onClose();
        } else {
          setErrorMessage(res?.message || 'Invalid email address or password.');
        }
      } else {
        if (!name.trim()) {
          setErrorMessage('Full name is required for registration.');
          setLoading(false);
          return;
        }

        if (cleanPassword.length < 8) {
          setErrorMessage('Password must be at least 8 characters.');
          setLoading(false);
          return;
        }

        if (smsConsentPolicy?.registrationEnabled && smsConsentPolicy.requireChoice && !smsConsentChoiceMade) {
          setErrorMessage('Please choose Yes or No for optional SMS updates.');
          setLoading(false);
          return;
        }

        if (communicationConsentPolicy?.email?.registrationEnabled && communicationConsentPolicy.email.requireChoice && !emailConsentChoiceMade) {
          setErrorMessage('Please choose Yes or No for optional Email updates.');
          setLoading(false);
          return;
        }
        if (communicationConsentPolicy?.whatsapp?.registrationEnabled && communicationConsentPolicy.whatsapp.requireChoice && !whatsappConsentChoiceMade) {
          setErrorMessage('Please choose Yes or No for optional WhatsApp updates.');
          setLoading(false);
          return;
        }

        const res = await api.auth.register({
          name: name.trim(),
          email: cleanEmail,
          password: cleanPassword,
          role,
          phone: phone.trim(),
          companyName: companyName.trim(),
          ...(smsConsentPolicy?.registrationEnabled ? { smsAlertsEnabled } : {}),
          ...(communicationConsentPolicy?.email?.registrationEnabled ? { emailAlertsEnabled } : {}),
          ...(communicationConsentPolicy?.whatsapp?.registrationEnabled ? { whatsappAlertsEnabled } : {})
        });

        if (res && res.success && res.user && res.token) {
          try {
            localStorage.setItem('hybrid_auth_token', res.token);
            localStorage.removeItem('hybrid_current_user');
          } catch {}
          onLoginSuccess(res.user);
          onClose();
        } else {
          setErrorMessage(res?.message || 'Failed to register account. Please check details.');
        }
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Network error occurred while connecting to authentication service.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-2.5 sm:p-4 bg-slate-950/80 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="bg-slate-900 border border-slate-800 w-full max-w-[356px] sm:max-w-[392px] max-h-[calc(100dvh-1.25rem)] sm:max-h-[calc(100dvh-2rem)] rounded-2xl shadow-2xl relative text-white flex flex-col overflow-hidden"
      >
        {/* Pinned Compact Header with Always-Visible Close Button */}
        <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 border-b border-slate-800/80 flex items-center justify-between gap-2.5 shrink-0 bg-slate-900">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 bg-gradient-to-tr from-emerald-500 to-teal-500 rounded-lg flex items-center justify-center shrink-0 shadow-sm shadow-emerald-500/20">
              <User className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-950" />
            </div>
            <div className="min-w-0">
              <h2 id="auth-modal-title" className="text-sm sm:text-base font-extrabold tracking-tight text-white leading-tight truncate">
                {mode === 'login'
                  ? (modalSettings?.authModal?.loginTitle || 'Welcome Back')
                  : (modalSettings?.authModal?.registerTitle || 'Create an Account')}
              </h2>
              <p className="text-[11px] text-slate-400 leading-tight truncate mt-0.5">
                Jobs, alerts &amp; CV tools in one account
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/90 text-slate-200 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact Scrollable Body */}
        <div className="px-3.5 py-3 sm:px-4 sm:py-3.5 overflow-y-auto overscroll-contain space-y-2.5">
          {/* Compact Mode Switcher */}
          <div className="grid grid-cols-2 bg-slate-950 p-0.5 rounded-xl border border-slate-800 text-[11px] sm:text-xs font-bold">
            <button
              type="button"
              onClick={() => { setMode('register'); setErrorMessage(null); }}
              className={`py-1.5 px-2 rounded-[10px] transition-all cursor-pointer whitespace-nowrap truncate ${
                mode === 'register'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {modalSettings?.authModal?.registerTab || 'Register'}
            </button>
            <button
              type="button"
              onClick={() => { setMode('login'); setErrorMessage(null); }}
              className={`py-1.5 px-2 rounded-[10px] transition-all cursor-pointer whitespace-nowrap truncate ${
                mode === 'login'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {modalSettings?.authModal?.loginTab || 'Login'}
            </button>
          </div>

          {/* Unboxed Compact Info Note */}
          {mode === 'register' && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-400 leading-snug">
              <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>One account gives full access to CVs, jobs, and posting.</span>
            </p>
          )}

          {errorMessage && (
            <div className="p-2 bg-rose-950/50 border border-rose-800/80 rounded-xl text-[11px] text-rose-300 flex items-start gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span className="font-medium leading-snug">{errorMessage}</span>
            </div>
          )}

          {/* Auth Form */}
          <form onSubmit={handleSubmit} className="space-y-2 sm:space-y-2.5">
            {mode === 'register' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-0.5">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => { setName(e.target.value); setErrorMessage(null); clearPhoneVerification(); }}
                  placeholder="Muhammad Ali"
                  className="w-full h-9 px-3 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs sm:text-[13px] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/70 focus:border-emerald-500"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-0.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setErrorMessage(null); clearPhoneVerification(); }}
                  placeholder="ali@example.com"
                  className="w-full h-9 pl-8 pr-3 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs sm:text-[13px] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/70 focus:border-emerald-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-0.5">Password</label>
              <div className="relative">
                <Lock className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setErrorMessage(null); clearPhoneVerification(); }}
                  placeholder="••••••••"
                  className="w-full h-9 pl-8 pr-3 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs sm:text-[13px] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/70 focus:border-emerald-500"
                />
              </div>
            </div>

            {mode === 'register' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-0.5">WhatsApp Phone Number</label>
                  <div className="relative">
                    <Phone className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => { setPhone(e.target.value); setErrorMessage(null); clearPhoneVerification(); }}
                      placeholder="+92 300 1234567"
                      className="w-full h-9 pl-8 pr-3 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs sm:text-[13px] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/70 focus:border-emerald-500"
                    />
                  </div>
                </div>


                {smsConsentPolicy?.registrationEnabled === true && (
                  <div className="rounded-lg border border-slate-700 bg-slate-950/70 p-3 space-y-2">
                    <p className="text-[11px] font-semibold text-slate-200">SMS Updates Permission</p>
                    <p className="text-[10px] leading-relaxed text-slate-400">{smsConsentPolicy.consentText}</p>
                    {smsConsentPolicy.requireChoice ? (
                      <div className="flex gap-4 text-[11px] text-slate-200">
                        <label className="flex items-center gap-2"><input type="radio" name="smsConsent" checked={smsConsentChoiceMade && smsAlertsEnabled} onChange={() => { setSmsAlertsEnabled(true); setSmsConsentChoiceMade(true); }} /> Yes, I agree</label>
                        <label className="flex items-center gap-2"><input type="radio" name="smsConsent" checked={smsConsentChoiceMade && !smsAlertsEnabled} onChange={() => { setSmsAlertsEnabled(false); setSmsConsentChoiceMade(true); }} /> No, thanks</label>
                      </div>
                    ) : (
                      <label className="flex items-start gap-2 text-[10px] text-slate-300">
                        <input type="checkbox" className="mt-0.5" checked={smsAlertsEnabled} onChange={(e) => setSmsAlertsEnabled(e.target.checked)} />
                        <span>I agree to receive optional SMS updates.</span>
                      </label>
                    )}
                    <p className="text-[9px] text-slate-500">This permission is optional and can be changed later in account settings. Reply STOP to opt out.</p>
                  </div>
                )}

                {communicationConsentPolicy?.email?.registrationEnabled === true && (
                  <div className="rounded-lg border border-slate-700 bg-slate-950/70 p-3 space-y-2">
                    <p className="text-[11px] font-semibold text-slate-200">Email Updates Permission</p>
                    <p className="text-[10px] leading-relaxed text-slate-400">{communicationConsentPolicy.email.consentText}</p>
                    {communicationConsentPolicy.email.requireChoice ? (
                      <div className="flex gap-4 text-[11px] text-slate-200">
                        <label className="flex items-center gap-2"><input type="radio" name="emailConsent" checked={emailConsentChoiceMade && emailAlertsEnabled} onChange={() => { setEmailAlertsEnabled(true); setEmailConsentChoiceMade(true); }} /> Yes, I agree</label>
                        <label className="flex items-center gap-2"><input type="radio" name="emailConsent" checked={emailConsentChoiceMade && !emailAlertsEnabled} onChange={() => { setEmailAlertsEnabled(false); setEmailConsentChoiceMade(true); }} /> No, thanks</label>
                      </div>
                    ) : (
                      <label className="flex items-start gap-2 text-[10px] text-slate-300"><input type="checkbox" className="mt-0.5" checked={emailAlertsEnabled} onChange={(e) => setEmailAlertsEnabled(e.target.checked)} /><span>I agree to receive optional Email updates.</span></label>
                    )}
                    <p className="text-[9px] text-slate-500">Optional. You can change this permission later in account settings.</p>
                  </div>
                )}

                {communicationConsentPolicy?.whatsapp?.registrationEnabled === true && (
                  <div className="rounded-lg border border-slate-700 bg-slate-950/70 p-3 space-y-2">
                    <p className="text-[11px] font-semibold text-slate-200">WhatsApp Updates Permission</p>
                    <p className="text-[10px] leading-relaxed text-slate-400">{communicationConsentPolicy.whatsapp.consentText}</p>
                    {communicationConsentPolicy.whatsapp.requireChoice ? (
                      <div className="flex gap-4 text-[11px] text-slate-200">
                        <label className="flex items-center gap-2"><input type="radio" name="whatsappConsent" checked={whatsappConsentChoiceMade && whatsappAlertsEnabled} onChange={() => { setWhatsappAlertsEnabled(true); setWhatsappConsentChoiceMade(true); }} /> Yes, I agree</label>
                        <label className="flex items-center gap-2"><input type="radio" name="whatsappConsent" checked={whatsappConsentChoiceMade && !whatsappAlertsEnabled} onChange={() => { setWhatsappAlertsEnabled(false); setWhatsappConsentChoiceMade(true); }} /> No, thanks</label>
                      </div>
                    ) : (
                      <label className="flex items-start gap-2 text-[10px] text-slate-300"><input type="checkbox" className="mt-0.5" checked={whatsappAlertsEnabled} onChange={(e) => setWhatsappAlertsEnabled(e.target.checked)} /><span>I agree to receive optional WhatsApp updates.</span></label>
                    )}
                    <p className="text-[9px] text-slate-500">Optional. You can change this permission later in account settings.</p>
                  </div>
                )}

                {role === 'Employer/Job Poster' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-300 mb-0.5">Company / Organization Name</label>
                    <input
                      type="text"
                      required
                      value={companyName}
                      onChange={(e) => { setCompanyName(e.target.value); clearPhoneVerification(); }}
                      placeholder="Techlogix Pakistan"
                      className="w-full h-9 px-3 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs sm:text-[13px] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/70 focus:border-emerald-500"
                    />
                  </div>
                )}

                {phoneOtpMode !== 'disabled' && (
                  <div className="rounded-lg border border-slate-700 bg-slate-950/70 p-2 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-300">{phoneOtpMode === 'required' ? 'Phone verification required' : 'Optional phone verification'}</span>
                      {phoneVerificationToken && <span className="text-[10px] font-bold text-emerald-400">Verified</span>}
                    </div>
                    {!phoneVerificationToken && (
                      <>
                        <button type="button" onClick={handleSendPhoneOtp} disabled={otpBusy || otpCooldown > 0} className="w-full rounded-lg bg-slate-800 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50">
                          {otpBusy ? 'Please wait…' : otpCooldown > 0 ? `Resend in ${otpCooldown}s` : otpChallengeId ? 'Resend verification code' : 'Send phone verification code'}
                        </button>
                        {otpChallengeId && (
                          <div className="flex gap-2">
                            <input type="text" inputMode="numeric" maxLength={6} value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/\\D/g, '').slice(0, 6))} placeholder="6-digit code" className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white" />
                            <button type="button" onClick={handleVerifyPhoneOtp} disabled={otpBusy || otpCode.length !== 6} className="rounded-lg bg-emerald-500 px-3 py-2 text-[10px] font-black text-slate-950 disabled:opacity-50">Verify</button>
                          </div>
                        )}
                      </>
                    )}
                    {otpNotice && <p className="text-[10px] text-emerald-300">{otpNotice}</p>}
                    {phoneOtpMode === 'optional' && <p className="text-[9px] text-slate-500">Aap OTP verify kiye baghair bhi register kar sakte hain.</p>}
                  </div>
                )}

                {/* DYNAMIC FORM FIELDS CREATED BY ADMIN */}
                {customFormFields.filter(f => f.active).length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-400">
                      <Sparkles className="w-3 h-3" />
                      <span>Additional Information</span>
                    </div>

                    {customFormFields.filter(f => f.active).map((field) => (
                      <div key={field.id}>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-0.5">
                          {field.label} {field.required && <span className="text-rose-400">*</span>}
                        </label>
                        {field.type === 'select' ? (
                          <select
                            required={field.required}
                            value={dynamicValues[field.id] || ''}
                            onChange={(e) => handleDynamicChange(field.id, e.target.value)}
                            className="w-full h-9 px-2.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/70 focus:border-emerald-500"
                          >
                            <option value="">Select an option</option>
                            {field.options?.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        ) : field.type === 'textarea' ? (
                          <textarea
                            rows={2}
                            required={field.required}
                            value={dynamicValues[field.id] || ''}
                            onChange={(e) => handleDynamicChange(field.id, e.target.value)}
                            className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/70 focus:border-emerald-500"
                          />
                        ) : (
                          <input
                            type={field.type === 'number' ? 'number' : 'text'}
                            required={field.required}
                            value={dynamicValues[field.id] || ''}
                            onChange={(e) => handleDynamicChange(field.id, e.target.value)}
                            placeholder={`Enter ${field.label}`}
                            className="w-full h-9 px-3 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/70 focus:border-emerald-500"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-extrabold text-xs sm:text-[13px] shadow-lg shadow-emerald-500/15 hover:brightness-105 active:scale-[0.99] transition-all mt-1 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              <span>
                {mode === 'login'
                  ? (modalSettings?.authModal?.loginCta || 'Login to Portal')
                  : (modalSettings?.authModal?.registerCta || `Complete Registration as ${role}`)}
              </span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
