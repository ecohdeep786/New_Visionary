import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright-core';

const base = process.env.REVIEW_URL || 'http://localhost:4173';
const name = process.env.REVIEW_BROWSER || 'chromium';
const browser = await ({ chromium, firefox, webkit })[name].launch(
  name === 'chromium' && process.platform === 'win32' ? { channel: 'msedge' } : {},
);
const sizes = [[320,667],[360,740],[390,844],[430,932],[768,1024],[844,390],[1024,768],[1280,800],[1440,900],[1920,1080],[2560,1440]];
const roles = ['/student','/teacher','/parent','/professional','/organization'];
const companyLinks = ['/careers#teams','/research','/safety','/updates'];

async function expectSection(page, id) {
  await page.waitForFunction(id => {
    const section = document.getElementById(id);
    const y = section?.getBoundingClientRect().top;
    return section && document.activeElement === section && y >= 40 && y < innerHeight;
  }, id);
}

try {
  for (const [width,height] of sizes) {
    const page = await browser.newPage({viewport:{width,height},hasTouch:width <= 430,reducedMotion:'reduce'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(new URL('/about#team',base).href);
      await expectSection(page, 'team');
      const main = page.getByRole('main');
      const team = main.locator('#team');
      await team.getByRole('heading',{name:'The team behind Visionary.'}).waitFor();
      assert.deepEqual(await team.locator('a').evaluateAll(xs=>xs.map(x=>x.getAttribute('href'))),companyLinks);
      assert.deepEqual(await main.locator('.about-directory').first().locator('a').evaluateAll(xs=>xs.map(x=>x.getAttribute('href'))),roles);
      assert.equal(await main.getByRole('link',{name:'Get started',exact:true}).getAttribute('href'),'/register');
      await main.getByRole('link',{name:'Read our mission'}).click();
      await expectSection(page, 'mission');
      await main.locator('#mission').getByText('Build AI intelligence for anyone, anywhere, from student to organization, in India’s native languages.').waitFor();
      await page.goBack();
      await expectSection(page, 'team');
      await page.reload();
      await expectSection(page, 'team');
      for (const scale of ['100%','200%']) {
        await page.evaluate(size=>document.documentElement.style.fontSize=size,scale);
        const clips = await main.locator('h1,h2,h3,p,.about-links a').evaluateAll(els=>els.filter(el=>{
          if (!el.getClientRects().length) return false;
          let left = 0;
          let right = document.documentElement.clientWidth;
          for (let parent = el.parentElement; parent; parent = parent.parentElement) {
            if (['hidden','clip','auto','scroll'].includes(getComputedStyle(parent).overflowX)) {
              const bound = parent.getBoundingClientRect();
              left = Math.max(left, bound.left);
              right = Math.min(right, bound.right);
            }
          }
          const range = document.createRange();
          range.selectNodeContents(el);
          return [...range.getClientRects()].some(rect => rect.width > 0 && (rect.left < left - 1 || rect.right > right + 1));
        }).map(el=>el.textContent.trim().slice(0,60)));
        assert.deepEqual(clips,[],width+'px '+scale);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      }
      if (width===390||width===1440) {
        await page.goto(new URL('/how-it-works',base).href);
        const footer = page.getByRole('contentinfo');
        const teamLink = footer.getByRole('link',{name:'Team',exact:true});
        if (!(await teamLink.isVisible())) await footer.getByRole('button',{name:'Company'}).click();
        await teamLink.click();
        await expectSection(page,'team');
        await team.getByRole('link',{name:/Explore our teams/}).click();
        await page.waitForURL('**/careers#teams');
        await page.locator('#teams h2').waitFor();
        await page.goBack();
        for(const route of roles){
          await main.locator('.about-links a[href="'+route+'"]').click();
          await page.waitForURL('**'+route);
          await page.locator('main h1').first().waitFor();
          await page.goBack();
        }
      }
      assert.deepEqual(errors,[]);
      console.log('PASS',name,width+'×'+height,'mission, Team, role links and text scaling');
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
