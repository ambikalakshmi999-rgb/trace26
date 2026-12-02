const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:1000},colorScheme:'light'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error));
    await page.goto(process.argv[2]);
    await page.getByLabel('Username').fill('workspace-admin');
    await page.getByLabel('Password').fill(process.env.APP_PASSWORD);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('button',{name:'Load sample data'}).click();
    await page.getByText('Sample records are labeled in each collection').waitFor();
    await page.locator('#appearance').selectOption('Light');
    await page.waitForTimeout(100);
    await page.screenshot({path:'docs/dashboard.png',fullPage:true});
    await page.getByRole('navigation').getByRole('button').nth(1).click();
    await page.locator('#search').fill('no-matching-record');
    await page.getByText('No records to display.').waitFor();
    await page.getByRole('navigation').getByRole('button',{name:'Overview'}).click();
    await page.setViewportSize({width:390,height:844});
    await page.locator('#appearance').selectOption('Dark');
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) throw Error('Mobile dashboard overflow');
    await page.screenshot({path:'docs/mobile.png',fullPage:true});
    await page.getByRole('button',{name:'Sign out'}).click();
    await page.getByRole('heading',{name:'Sign in'}).waitFor();
    if(errors.length)throw errors[0];
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
