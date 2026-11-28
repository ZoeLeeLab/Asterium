/* global document, getComputedStyle, window */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { build, preview } from 'vite';
import { autoTestEvidence, autoTestOutput, createTestViteServer, launchTestBrowser, runAutoTest } from './helpers/autoTest.mjs';

await runAutoTest(async () => {
  const config = { configFile: 'vite.renderer.config.ts', logLevel: 'error', cacheDir: autoTestOutput(), build: { outDir: autoTestOutput() } };
  await build(config);
  const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
  const loader = await createTestViteServer({ configFile: 'vite.renderer.config.ts', server: { middlewareMode: true } });
  const { createTestState } = await loader.ssrLoadModule(path.resolve('tests/fixtures/applicationState.ts'));
  const { FeatherBoxStore } = await loader.ssrLoadModule(path.resolve('src/main/featherBox/FeatherBoxStore.ts'));
  const store = new FeatherBoxStore(path.join(autoTestOutput(), 'feather-box.v1.json'));
  const state = createTestState();
  const [assistant, user, secondReply] = state.conversations[0].messages;
  const selected = '等风进来，再把今天的故事慢慢讲完。';
  assistant.content = `那就把窗留一会儿。${selected}`;
  user.content = '今天的雨停得很晚，窗边那盏灯却比昨天亮了一点。';
  secondReply.content = '等天气好一点，我们沿着旧河岸慢慢走，看看春天又给小路添了些什么。';
  const browser = await launchTestBrowser(chromium, { headless: true,
    executablePath: process.env.ASTERIUM_BROWSER_EXE ?? path.join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe') });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.exposeFunction('fixtureListFeathers', () => store.list());
    await page.exposeFunction('fixtureAddFeather', input => store.add(input));
    await page.exposeFunction('fixtureCategorizeFeather', input => store.categorize(input));
    await page.exposeFunction('fixtureUpdateFeatherNote', input => store.updateNote(input));
    await page.exposeFunction('fixtureRemoveFeatherEntry', input => store.removeEntry(input));
    await page.addInitScript(fixture => {
      if (!localStorage.getItem('asterium.prototype.v7')) localStorage.setItem('asterium.prototype.v7', JSON.stringify(fixture));
      localStorage.setItem('asterium.appearance.v1', JSON.stringify({ theme: 'rainy-study', mode: 'dark' }));
      window.asteriumFeatherBox = {
        list: window.fixtureListFeathers,
        add: window.fixtureAddFeather,
        categorize: window.fixtureCategorizeFeather,
        updateNote: window.fixtureUpdateFeatherNote,
        removeEntry: window.fixtureRemoveFeatherEntry,
      };
    }, state);
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/#/chat`);
    const launcher = page.getByRole('button', { name: '片羽匣', exact: true });
    const rail = page.locator('.chat-right-scroll');
    const reader = page.getByRole('dialog', { name: '片羽匣' });
    const paper = reader.getByRole('listitem');
    const paperText = reader.locator('.feather-box-paper-text');
    const paperScroll = reader.getByRole('region', { name: '收藏的文字' });
    const close = reader.getByRole('button', { name: '关闭', exact: true });
    await launcher.waitFor();
    assert.match(await launcher.evaluate(element => element.previousElementSibling.textContent), /伙伴日记本/);
    assert.match(await launcher.evaluate(element => getComputedStyle(element, '::before').borderImageSource), /feather-box-window-frame/);
    assert.match(await launcher.locator('.feather-box-launcher-quill').evaluate(element => getComputedStyle(element).backgroundImage), /feather-box-quill/);
    const hiddenScrollbars = locator => locator.evaluate(element => getComputedStyle(element).scrollbarWidth === 'none'
      && getComputedStyle(element, '::-webkit-scrollbar').display === 'none');
    assert.equal(await hiddenScrollbars(rail), true);
    const evidence = autoTestEvidence('feather-box-browser');
    await page.locator('.chat-right-footer').screenshot({ path: path.join(evidence, 'launcher.png'), animations: 'disabled' });
    const railWidth = (await rail.boundingBox()).width;
    await launcher.click();
    await reader.getByText(/还没有收藏/).waitFor();
    const bounds = await reader.boundingBox();
    assert.ok(Math.abs(bounds.x + bounds.width / 2 - 720) <= 1);
    assert.equal((await rail.boundingBox()).width, railWidth);
    await page.waitForFunction(() => document.activeElement?.classList.contains('feather-box-scroll'));
    await page.keyboard.press('Tab');
    assert.equal(await close.evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await paperScroll.evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('Escape');
    await reader.waitFor({ state: 'hidden' });
    await launcher.waitFor();
    await page.waitForFunction(() => document.activeElement?.classList.contains('feather-box-launcher'));

    const whole = page.locator(`#chat-message-${secondReply.id}`);
    await whole.hover();
    await whole.getByRole('button', { name: '收藏', exact: true }).click();
    await page.getByText('已收入片羽匣', { exact: true }).waitFor();

    async function selectText(id, text) {
      const body = page.locator(`#chat-message-${id} .markdown-content p`);
      const position = await body.evaluate((element, text) => {
        const node = element.firstChild;
        const start = node.textContent.indexOf(text);
        const selection = window.getSelection();
        selection.setBaseAndExtent(node, start, node, start + text.length);
        const bounds = selection.getRangeAt(0).getBoundingClientRect();
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
      }, text);
      await page.mouse.click(position.x, position.y, { button: 'right' });
    }
    await selectText(assistant.id, selected);
    const menu = page.getByRole('menu', { name: '选中文字操作' });
    await menu.waitFor();
    assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['引用选中内容', '收藏选中文字']);
    await menu.getByRole('menuitem', { name: '收藏选中文字' }).click();
    await selectText(user.id, user.content);
    await menu.waitFor();
    assert.deepEqual(await menu.getByRole('menuitem').allTextContents(), ['收藏选中文字']);
    await menu.getByRole('menuitem', { name: '收藏选中文字' }).click();
    await page.waitForFunction(async () => (await window.asteriumFeatherBox.list()).entries.length === 3);
    await page.reload();
    await launcher.click();
    await paper.first().waitFor();
    assert.deepEqual(await paperText.allTextContents(), [user.content, selected, secondReply.content]);
    assert.equal(await paper.first().getByLabel('用户的头像', { exact: true }).count(), 1);
    assert.equal(await paper.nth(1).getByLabel('测试伙伴 A的头像', { exact: true }).count(), 1);
    assert.match(await paper.first().evaluate(element => getComputedStyle(element, '::after').backgroundImage), /feather-box-mist/);
    assert.match(await paper.nth(1).evaluate(element => getComputedStyle(element, '::after').backgroundImage), /feather-box-flourish/);
    assert.match(await paper.nth(2).evaluate(element => getComputedStyle(element, '::after').backgroundImage), /feather-box-golden-moon/);
    assert.equal(new Set(await paper.evaluateAll(elements => elements.map(element => getComputedStyle(element).getPropertyValue('--paper-corner-wash')))).size, 3);
    assert.match(await paper.first().locator('.feather-box-paper-quill').evaluate(element => getComputedStyle(element).backgroundImage), /feather-box-quill/);
    assert.equal(await paper.first().locator('.feather-box-avatar').evaluate(element => getComputedStyle(element).borderTopStyle), 'double');
    assert.equal(await reader.evaluate(element => getComputedStyle(element).borderTopWidth), '2px');
    assert.match(await reader.evaluate(element => getComputedStyle(element, '::before').borderImageSource), /feather-box-window-frame/);
    assert.match(await reader.locator('.feather-box-window-motifs').evaluate(element => getComputedStyle(element, '::after').backgroundImage), /feather-box-paper-edge/);
    assert.match(await reader.locator('.feather-box-index-paper').evaluate(element => getComputedStyle(element, '::after').backgroundImage), /feather-box-paper-edge/);
    assert.match(await paper.first().locator('time').getAttribute('datetime'), /^\d{4}-\d{2}-\d{2}T/);
    assert.match(await paperText.first().evaluate(element => getComputedStyle(element).fontFamily), /Songti|SimSun|Serif SC/);

    const allFeathers = reader.getByRole('button', { name: /全部片羽/ });
    assert.match(await allFeathers.textContent(), /3$/);
    await reader.getByRole('button', { name: /测试伙伴 A.*2/ }).click();
    assert.deepEqual(await paperText.allTextContents(), [selected, secondReply.content]);
    await allFeathers.click();
    await paper.nth(1).getByRole('combobox', { name: '纸笺分类' }).selectOption('warm-moments');
    const warm = reader.getByRole('button', { name: /^温柔时刻/ });
    await reader.getByRole('button', { name: /温柔时刻\s*1/ }).waitFor();
    await warm.click();
    assert.deepEqual(await paperText.allTextContents(), [selected]);
    await allFeathers.click();
    await reader.getByRole('button', { name: '新建分类' }).click();
    await reader.getByRole('textbox', { name: '分类名称' }).fill('雨天片段');
    await reader.getByRole('button', { name: '添加', exact: true }).click();
    await reader.getByRole('button', { name: /^雨天片段/ }).waitFor();
    await paper.first().getByRole('combobox', { name: '纸笺分类' }).selectOption({ label: '雨天片段' });
    await reader.getByRole('button', { name: /雨天片段\s*1/ }).waitFor();
    await reader.getByRole('button', { name: '重命名收藏夹 雨天片段' }).click();
    const rename = reader.getByRole('textbox', { name: '收藏夹名称' });
    assert.equal(await rename.inputValue(), '雨天片段');
    await rename.fill('留在窗边');
    await reader.getByRole('button', { name: '保存', exact: true }).click();
    await reader.getByRole('button', { name: /^留在窗边\s*1/ }).waitFor();
    assert.equal(await paper.first().getByRole('combobox').locator('option:checked').textContent(), '留在窗边');

    const note = '喜欢这句里那一点光。以后想起阴天，也会想起窗边的灯。';
    const finalNote = '想把这晚的一点光留给以后。';
    const firstPaper = paper.first();
    await firstPaper.getByRole('button', { name: '添加标注' }).click();
    const field = firstPaper.getByRole('textbox', { name: '我的标注' });
    await field.fill(note);
    await firstPaper.getByRole('button', { name: '保存标注' }).click();
    await firstPaper.getByText(note, { exact: true }).waitFor();
    await firstPaper.getByRole('button', { name: '编辑标注' }).click();
    await field.fill('这次编辑会取消。');
    await field.press('Escape');
    await firstPaper.getByText(note, { exact: true }).waitFor();
    await firstPaper.getByRole('button', { name: '编辑标注' }).click();
    await field.fill(finalNote);
    await firstPaper.getByRole('button', { name: '保存标注' }).click();
    await firstPaper.getByText(finalNote, { exact: true }).waitFor();
    const secondPaper = paper.nth(1);
    await secondPaper.getByRole('button', { name: '添加标注' }).click();
    const secondNote = '有些故事适合慢一点讲，留一点空白给窗外的风。';
    await secondPaper.getByRole('textbox', { name: '我的标注' }).fill(secondNote);
    await secondPaper.getByRole('button', { name: '保存标注' }).click();
    await secondPaper.getByText(secondNote, { exact: true }).waitFor();
    await close.click();
    assert.equal(await page.getByText(finalNote, { exact: true }).count(), 0);
    await page.reload();
    await launcher.click();
    await paper.first().waitFor();
    await firstPaper.getByText(finalNote, { exact: true }).waitFor();
    assert.equal(await paper.first().getByRole('combobox').locator('option:checked').textContent(), '留在窗边');
    await page.screenshot({ path: path.join(evidence, 'reader.png'), animations: 'disabled' });
    const firstCard = await paper.first().boundingBox();
    const thirdCard = await paper.nth(2).boundingBox();
    await page.screenshot({ path: path.join(evidence, 'paper-corners.png'), animations: 'disabled', clip: {
      x: firstCard.x + firstCard.width - 237, y: firstCard.y - 4, width: 247,
      height: thirdCard.y + thirdCard.height - firstCard.y + 12,
    } });
    const search = reader.getByRole('searchbox', { name: '搜索片羽' });
    await search.fill('一点光留给以后');
    assert.deepEqual(await paperText.allTextContents(), [user.content]);
    await search.press('Escape');
    assert.equal(await search.inputValue(), '');
    await firstPaper.getByRole('button', { name: '编辑标注' }).click();
    await field.fill('');
    await firstPaper.getByRole('button', { name: '保存标注' }).click();
    await firstPaper.getByRole('button', { name: '添加标注' }).waitFor();
    assert.equal((await store.list()).entries[0].note, undefined);

    const longText = (await readFile(new URL('./fixtures/feather-box-long-paper.txt', import.meta.url), 'utf8')).replaceAll('\r\n', '\n').trim();
    const longSuffix = longText.split('\n').at(-1);
    await store.add({ text: longText, author: { id: 'synthetic-long-author', name: '合成读者' } });
    await close.click();
    await launcher.click();
    await search.fill(longSuffix);
    const openPaper = reader.getByRole('button', { name: /^打开纸笺/ });
    await openPaper.waitFor();
    assert.ok(await paperText.evaluate(element => {
      const style = getComputedStyle(element);
      return style.textOverflow === 'ellipsis' && element.scrollWidth > element.clientWidth
        && Math.abs(element.clientHeight - parseFloat(style.lineHeight)) <= 1;
    }));
    const longCard = await paper.first().boundingBox();
    await page.screenshot({ path: path.join(evidence, 'long-paper-preview.png'), animations: 'disabled', clip: longCard });
    await openPaper.click();
    const detail = reader.getByRole('region', { name: '纸笺全文' });
    const detailText = detail.locator('.feather-box-paper-text');
    assert.equal(await detailText.textContent(), longText);
    assert.equal(await detailText.evaluate(element => getComputedStyle(element).whiteSpace), 'pre-wrap');
    const openCard = detail.getByRole('article');
    assert.equal(await openCard.getAttribute('data-pattern'), 'garden');
    assert.equal(await openCard.getByRole('button', { name: '删除收藏' }).count(), 1);
    await paperScroll.evaluate(element => { element.scrollTop = element.scrollHeight; });
    assert.ok(await paperScroll.evaluate(element => element.scrollTop > 0));
    await paperScroll.evaluate(element => { element.scrollTop = 0; });
    await detail.getByRole('button', { name: '返回列表' }).click();
    assert.equal(await openPaper.evaluate(element => element === document.activeElement), true);
    await openPaper.click();
    await page.screenshot({ path: path.join(evidence, 'detail.png'), animations: 'disabled' });
    await openCard.getByRole('button', { name: '删除收藏' }).click();
    const confirmation = openCard.getByRole('group', { name: '确认删除收藏' });
    await confirmation.getByRole('button', { name: '取消' }).click();
    await openCard.getByRole('button', { name: '删除收藏' }).click();
    await confirmation.getByRole('button', { name: '确认删除' }).click();
    await reader.getByText('没有找到符合搜索的纸笺。', { exact: true }).waitFor();
    assert.ok(!(await store.list()).entries.some(entry => entry.text === longText));
    await search.fill('');

    await Promise.all(Array.from({ length: 24 }, (_, index) => store.add({ text: `合成纸笺 ${index}。这段示例文字用于验证匣子内的滚动。`,
      author: { id: state.partners[0].id, name: state.partners[0].publicIdentity.displayName } })));
    await Promise.all(Array.from({ length: 12 }, (_, index) => store.categorize({ kind: 'create', name: `合成收藏夹 ${index}` })));
    await close.click();
    await page.setViewportSize({ width: 1180, height: 620 });
    await rail.evaluate(element => { element.scrollTop = 0; });
    assert.ok(await rail.evaluate(element => element.scrollHeight > element.clientHeight));
    const launcherTop = (await launcher.boundingBox()).y;
    assert.ok(launcherTop + (await launcher.boundingBox()).height < 620);
    await rail.hover();
    await page.mouse.wheel(0, 640);
    await page.waitForFunction(() => document.querySelector('.chat-right-scroll').scrollTop > 0);
    assert.equal(await hiddenScrollbars(rail), true);
    assert.equal((await launcher.boundingBox()).y, launcherTop);
    await launcher.click();
    await paper.last().waitFor();
    assert.equal(await paper.count(), 27);
    const nav = reader.getByRole('navigation', { name: '片羽匣分类' });
    const searchY = (await search.boundingBox()).y;
    assert.ok(await nav.evaluate(element => element.scrollHeight > element.clientHeight));
    await nav.evaluate(element => { element.scrollTop = element.scrollHeight; });
    assert.equal((await search.boundingBox()).y, searchY);
    await paperScroll.hover();
    await page.mouse.wheel(0, 600);
    await page.waitForFunction(() => document.querySelector('.feather-box-scroll').scrollTop > 0);
    assert.equal(await hiddenScrollbars(paperScroll), true);
    await paperScroll.focus();
    await page.keyboard.press('End');
    await page.waitForFunction(() => {
      const list = document.querySelector('.feather-box-scroll');
      return list.scrollHeight - list.clientHeight - list.scrollTop <= 1;
    });
    console.log(JSON.stringify({ exactSnapshots: true, localNotes: true, rename: true, search: true, readAndDelete: true, keyboardFocus: true, independentScrolling: true, hiddenScrollbars: true, evidence }));
  } finally {
    await browser.close();
    await loader.close();
    await new Promise(resolve => server.httpServer.close(resolve));
  }
});
