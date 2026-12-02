const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:1250,height:850}});
    const errors = [];
    page.on('pageerror', error => errors.push(error));
    await page.goto(process.argv[2]);
    await page.getByLabel('Username').fill('workspace-admin');
    await page.getByLabel('Password').fill(process.env.APP_PASSWORD);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    const slug = 'trace26';
    if (slug === 'rzak-vault') {
      await page.getByRole('button',{name:'Encrypt new document'}).click();
      await page.getByLabel('Title',{exact:true}).fill('Local fixture — handover notes');
      await page.getByLabel('Content',{exact:true}).fill('Training fixture. Review rotation status before handover.\nConfirm document ownership with the shift lead.');
      await page.getByRole('button',{name:'Save',exact:true}).click();
      await page.getByRole('button',{name:'Preview',exact:true}).click();
      await page.getByText('Training fixture.',{exact:false}).waitFor();
    } else {
      await page.getByRole('button',{name:'Load sample data'}).click();
      await page.getByText('Sample data selected',{exact:true}).waitFor();
      const workflows = {
        'resolve26':['Update assignment or resolution','Troubleshooting guides'],
        'lakshmi-ledger':['Add expense','Budgets'],
        'trace26':['Report defect','Test execution'],
        'nimbus26':['Monitoring host'],
        'ak26-sentinel':['Inspect file'],
        'ra26-nexus':['Troubleshooting notes'],
        'ra-core':['Update incident','Service dependencies']
      };
      for (const label of workflows[slug]) {
        const control = page.getByText(label,{exact:true}).last();
        await control.click();
        if (await page.locator('dialog').isVisible()) await page.getByRole('button',{name:'Close dialog'}).click();
      }
      if (slug === 'trace26') await page.getByRole('button',{name:'Defect board',exact:true}).click();
      if (slug === 'resolve26') await page.getByRole('button',{name:'Inbox',exact:true}).click();
      if (slug === 'lakshmi-ledger') await page.getByRole('button',{name:'Journal',exact:true}).click();
      if (slug === 'nimbus26') await page.locator('[data-target]').first().click();
      if (slug === 'ra-core') await page.getByRole('button',{name:'Active incidents',exact:true}).click();
    }
    await page.getByLabel('Appearance').selectOption('Light');
    await page.screenshot({path:'docs/workflow.png',fullPage:true});
    if (await page.locator('dialog').isVisible()) await page.getByRole('button',{name:'Close dialog'}).click();
    await page.setViewportSize({width:390,height:844});
    await page.getByLabel('Appearance').selectOption('Dark');
    assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false,'Mobile layout overflow');
    await page.screenshot({path:'docs/mobile-workflow.png',fullPage:true});
    await page.getByLabel('Data source').selectOption('workspace');
    await page.getByRole('button',{name:'Test execution',exact:true}).click();
    await page.getByRole('button',{name:'New test case'}).click();
    for (const [label,value] of [['Test case','Fixture case'],['Area','Triage'],['Steps','Open fixture'],['Expected','Shown']]) {
      await page.getByLabel(label,{exact:true}).fill(value);
    }
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await page.getByRole('button',{name:'Record execution'}).click();
    await page.locator('dialog select[name=Result]').selectOption('Fail');
    await page.getByLabel('Evidence').fill('Fixture assertion failed');
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await page.getByText('Execution history',{exact:true}).click();
    await page.getByText('Fixture assertion failed',{exact:false}).waitFor();
    await page.getByRole('button',{name:'Sign out'}).click();
    await page.getByRole('heading',{name:'Sign in'}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('Browser workflow, mobile layout and sign-out checks passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
