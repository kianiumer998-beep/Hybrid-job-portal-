process.env.IS_TEST = 'true';

import assert from 'node:assert/strict';
import { SystemSettingsRepository } from '../db/repositories/SystemSettingsRepository';

async function run() {
  console.log('Running user dashboard bottom cards visibility tests...');

  // 1. Verify default values include all 3 cards enabled
  const defaultConf = await SystemSettingsRepository.getUserDashboardNavigationConfig();
  assert.equal(defaultConf.showMembershipHub !== false, true, 'showMembershipHub should default to true');
  assert.equal(defaultConf.showAutoRenewCard !== false, true, 'showAutoRenewCard should default to true');
  assert.equal(defaultConf.showPromoBannerCard !== false, true, 'showPromoBannerCard should default to true');

  // 2. Verify saving with all 3 disabled persists and reads back accurately
  const disabledConfig = {
    ...defaultConf,
    showMembershipHub: false,
    showAutoRenewCard: false,
    showPromoBannerCard: false
  };

  const savedDisabled = await SystemSettingsRepository.saveUserDashboardNavigationConfig(disabledConfig);
  assert.equal(savedDisabled.showMembershipHub, false, 'showMembershipHub should be false');
  assert.equal(savedDisabled.showAutoRenewCard, false, 'showAutoRenewCard should be false');
  assert.equal(savedDisabled.showPromoBannerCard, false, 'showPromoBannerCard should be false');

  const readbackDisabled = await SystemSettingsRepository.getUserDashboardNavigationConfig();
  assert.equal(readbackDisabled.showMembershipHub, false, 'Readback showMembershipHub should be false');
  assert.equal(readbackDisabled.showAutoRenewCard, false, 'Readback showAutoRenewCard should be false');
  assert.equal(readbackDisabled.showPromoBannerCard, false, 'Readback showPromoBannerCard should be false');

  // 3. Verify selectively enabling only membership and promo banner, keeping auto-renew disabled
  const selectiveConfig = {
    ...defaultConf,
    showMembershipHub: true,
    showAutoRenewCard: false,
    showPromoBannerCard: true
  };

  const savedSelective = await SystemSettingsRepository.saveUserDashboardNavigationConfig(selectiveConfig);
  assert.equal(savedSelective.showMembershipHub, true);
  assert.equal(savedSelective.showAutoRenewCard, false);
  assert.equal(savedSelective.showPromoBannerCard, true);

  const readbackSelective = await SystemSettingsRepository.getUserDashboardNavigationConfig();
  assert.equal(readbackSelective.showMembershipHub, true);
  assert.equal(readbackSelective.showAutoRenewCard, false);
  assert.equal(readbackSelective.showPromoBannerCard, true);

  // 4. Restore defaults
  const restoredConfig = {
    ...defaultConf,
    showMembershipHub: true,
    showAutoRenewCard: true,
    showPromoBannerCard: true
  };
  await SystemSettingsRepository.saveUserDashboardNavigationConfig(restoredConfig);
  const finalReadback = await SystemSettingsRepository.getUserDashboardNavigationConfig();
  assert.equal(finalReadback.showMembershipHub, true);
  assert.equal(finalReadback.showAutoRenewCard, true);
  assert.equal(finalReadback.showPromoBannerCard, true);

  console.log('✓ All user dashboard bottom cards visibility tests passed successfully!');
}

run().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
