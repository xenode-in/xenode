import { test, expect } from '@playwright/test';

test('Drive and Photos complete interactive Vault unlock without an opener @local', async ({page, context}, testInfo) => {
  test.skip(process.env.LOCAL_PRODUCT_JOURNEY !== '1', 'Requires a disposable local stack and an onboarded synthetic account');
  test.setTimeout(90_000);
  const email = process.env.BROWSER_TEST_EMAIL;
  const loginPassword = process.env.BROWSER_TEST_LOGIN_PASSWORD;
  const vaultPassword = process.env.BROWSER_TEST_VAULT_PASSWORD;
  if (!email || !loginPassword || !vaultPassword) throw new Error('Set BROWSER_TEST_EMAIL, BROWSER_TEST_LOGIN_PASSWORD and BROWSER_TEST_VAULT_PASSWORD for a disposable account');
  const driveOrigin = process.env.BROWSER_TEST_DRIVE_ORIGIN || 'http://localhost:3000';
  const photosOrigin = process.env.BROWSER_TEST_PHOTOS_ORIGIN || 'http://localhost:3002';
  // The two public origin knobs are restricted to loopback for this fixture.
  for (const origin of [driveOrigin, photosOrigin]) {
    if (!['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname)) throw new Error('Local browser journeys require loopback origins');
  }
  await page.setViewportSize({width:375,height:800});
  page.setDefaultTimeout(20_000);
  await page.goto(`${driveOrigin}/auth/login`);
  await page.getByLabel('Email or username', {exact:true}).fill(email);
  await page.getByLabel('Password', {exact:true}).fill(loginPassword);
  await page.getByRole('button', {name:'Sign in',exact:true}).click();
  if (process.env.BROWSER_TEST_ONBOARD === '1') {
    await page.getByLabel('Create a Vault password', {exact:true}).fill(vaultPassword);
    await page.getByLabel('Confirm Vault password', {exact:true}).fill(vaultPassword);
    await expect(page.getByRole('checkbox', {name:/Remember this browser for 30 days/})).not.toBeChecked();
    await page.getByRole('button', {name:'Get started',exact:true}).click();
    await expect(page.getByRole('heading', {name:'Save your 12-word recovery phrase',exact:true})).toBeVisible();
    await expect(page.getByRole('button', {name:'Continue',exact:true})).toBeDisabled();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', {name:'Save as PDF',exact:true}).click();
    await (await downloadPromise).saveAs(testInfo.outputPath('synthetic-recovery.pdf'));
    await page.getByRole('checkbox', {name:'I’ve saved my recovery phrase somewhere safe',exact:true}).check();
    await page.getByRole('button', {name:'Continue',exact:true}).click();
    await expect(page.getByRole('heading', {name:'Choose your theme',exact:true})).toBeVisible();
    await page.getByRole('button', {name:'Continue',exact:true}).click();
    if (process.env.BROWSER_TEST_REGION) {
      await expect(page.getByRole('heading', {name:'Where should we keep your files?',exact:true})).toBeVisible();
      await page.getByRole('button', {name:process.env.BROWSER_TEST_REGION}).click();
      await page.getByRole('button', {name:'Continue',exact:true}).click();
    }
    await expect(page.getByRole('heading', {name:'Pick an avatar',exact:true})).toBeVisible();
    await page.getByRole('button', {name:'Continue',exact:true}).click();
    await page.getByRole('button', {name:'Enter Xenode',exact:true}).click();
  } else {
    await page.getByLabel('Vault password', {exact:true}).fill(vaultPassword);
    await page.getByRole('button', {name:'Unlock and continue',exact:true}).click();
  }
  await page.waitForURL(`${driveOrigin}/dashboard`);
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
  const popupPromise = context.waitForEvent('page');
  await page.getByRole('link', {name:'Unlock in Xenode Accounts',exact:true}).click();
  const popup = await popupPromise;
  await popup.getByLabel('Vault password', {exact:true}).fill(vaultPassword);
  expect(await popup.evaluate(() => window.opener)).toBeNull();
  await popup.getByLabel('Vault password', {exact:true}).fill('not the right password');
  await popup.getByRole('button', {name:'Unlock Drive',exact:true}).click();
  await expect(popup.getByText('That Vault password isn’t right. Please try again.',{exact:true})).toBeVisible({timeout:20_000});
  await popup.getByLabel('Vault password', {exact:true}).fill(vaultPassword);
  const popupClosed = popup.waitForEvent('close',{timeout:20_000});
  await popup.getByRole('button', {name:'Unlock Drive',exact:true}).click();
  await popupClosed;
  await expect(page.getByRole('heading', {name:'Opening Drive',exact:true})).not.toBeVisible({timeout:10_000});
  await expect(page.getByRole('heading', {name:'Quick Access',exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({path:testInfo.outputPath('drive-unlocked.png')});

  await page.goto(`${photosOrigin}/auth/login?next=/library`);
  await page.waitForURL(`${photosOrigin}/library`);
  const photosPopupPromise = context.waitForEvent('page');
  await page.getByRole('link', {name:'Unlock in Xenode Accounts',exact:true}).click();
  const photosPopup = await photosPopupPromise;
  await photosPopup.getByLabel('Vault password', {exact:true}).fill(vaultPassword);
  expect(await photosPopup.evaluate(() => window.opener)).toBeNull();
  await photosPopup.getByRole('checkbox', {name:/Remember this browser for 30 days/}).check();
  const photosPopupClosed = photosPopup.waitForEvent('close',{timeout:20_000});
  await photosPopup.getByRole('button', {name:'Unlock Photos',exact:true}).click();
  await photosPopupClosed;
  await expect(page.getByRole('heading', {name:'Opening Photos',exact:true})).not.toBeVisible({timeout:10_000});
  await expect(page.getByRole('heading', {name:'Add your first photos',exact:true})).toBeVisible();
  await page.getByRole('button', {name:'Open menu',exact:true}).click();
  await page.getByRole('button', {name:'Albums',exact:true}).click();
  await expect(page.getByRole('heading', {name:'Albums',exact:true})).toBeVisible();
  await page.getByRole('button', {name:'Open menu',exact:true}).click();
  await page.getByRole('button', {name:'Trash',exact:true}).click();
  await expect(page.getByRole('heading', {name:'Trash',exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({path:testInfo.outputPath('photos-unlocked.png')});
  // The remembered browser opens the library again without a prompt.
  await page.reload();
  await expect(page.getByRole('heading', {name:'Add your first photos',exact:true})).toBeVisible({timeout:20_000});
  // The unlock overlay covers the page, so this click lands only once it is gone.
  await page.getByRole('button', {name:'Open menu',exact:true}).click();
  await page.getByRole('button', {name:'Albums',exact:true}).click();
  await expect(page.getByText('No albums yet',{exact:true})).toBeVisible();
  expect(context.pages().filter((open) => open.url().includes('/security/key-handoff'))).toHaveLength(0);
});
