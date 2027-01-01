/* global document, window, requestAnimationFrame, getComputedStyle */
import assert from 'node:assert/strict';
import { builtinModules } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import electronPath from 'electron';
import { build } from 'vite';
import { chromium } from 'playwright-core';
import { autoTestOutput, autoTestEvidence, runAutoTest, spawnTestProcess } from './helpers/autoTest.mjs';

// Exercise Chromium's real file-origin CSP, sandbox, native click and preload.
// The broker behind the typed channel is a synthetic spy, never a real service.
await runAutoTest(async () => {
  const out = autoTestOutput(), evidence = autoTestEvidence('web-card');
  await mkdir(out, {recursive:true}); await mkdir(evidence, {recursive:true});
  const external = ['electron', ...builtinModules, /^node:/];
  for (const [entry, name] of [['src/main/creation/creationFrame.ts', 'frame.cjs'], ['src/preload/preload.ts', 'preload.cjs']]) {
    await build({ configFile:false, logLevel:'error', cacheDir:out,
      build:{ target:'node22', outDir:out, emptyOutDir:false, lib:{ entry:path.resolve(entry), formats:['cjs'], fileName:()=>name }, rollupOptions:{ external } } });
  }
  const html = `<style>
    main{max-width:560px;margin:auto;font:14px/1.6 system-ui;color:#302f4c;background:#f6f4fc;padding:22px 24px;border-radius:18px}
    header,footer,#steps{display:flex;align-items:center;gap:8px}
    header{justify-content:space-between} small{color:#716a91;font:11px monospace;letter-spacing:1.5px}
    h3{margin:0;font-size:20px} #steps{margin:18px 0 12px}
    button{border:none;font:inherit;background:none;color:#5f537d;border-radius:12px;padding:7px 15px}
    #steps button{flex:1;background:#eae6f6} #steps .on{color:white;background:#554884}
    article{position:relative;background:#fffefa;border-radius:14px;padding:20px;overflow:hidden}
    b{font-size:18px} p{margin:6px 0 0;color:#5c5672}
    svg{position:absolute;right:10px;bottom:4px;width:126px}
    footer{margin-top:15px} #next{background:#fff;color:#49406f;font-weight:bold}
  </style>
  <main><header><h3>✦ 月球邮局</h3><small>ORBITAL POST &nbsp; / &nbsp; 03</small></header>
  <div id="steps"><button>月球</button><button>水星</button><button>木星</button></div>
  <article>
    <svg viewBox="0 0 140 100" aria-hidden="true">
      <circle cx="71" cy="49" r="36" fill="#f9c6ae"/>
      <path d="M45 24Q73 40 100 28M38 61Q68 81 97 65M55 49Q71 56 88 48" fill="none" stroke="#edac99" stroke-width="7" stroke-linecap="round"/>
      <ellipse cx="70" cy="52" rx="66" ry="12" transform="rotate(-22 70 52)" stroke="#77669a" fill="none" stroke-width="2"/>
      <path d="M18 12L21 22L30 25L21 28L18 38L15 28L6 25L15 22Z" fill="#9988c1"/>
      <circle cx="122" cy="80" r="3" fill="#f8b78f"/>
    </svg>
    <small id="stop"></small><br><b id="where"></b><p id="note"></p>
  </article>
  <footer><button id="next">下一站 →</button><button id="read">读取示例</button><output></output></footer></main>
  <script>
    let n = asterium.state ?? 0;
    function draw(){
      document.querySelector('#stop').textContent='STOP   0'+(n+1);
      document.querySelector('#where').textContent=['月光收发室','日出观测台','风暴图书馆'][n];
      document.querySelector('#note').textContent=['挑一张明信片，把月光一起寄走。','等太阳升起来，给信封盖一枚日出邮戳。','翻开第一页，听听风暴的声音。'][n];
      document.querySelectorAll('#steps button').forEach((el,i)=>{el.classList.toggle('on',i===n);el.onclick=()=>go(i)});
    }
    function go(i){n=i;asterium.save(n);draw()}
    draw();document.querySelector('#next').onclick=()=>go((n+1)%3);
    document.querySelector('#read').onclick=async()=>{document.querySelector('output').textContent=await asterium.readText('fixture.txt')};
    asterium.readText('hidden.txt').catch(()=>document.body.dataset.noAuto='yes');
    try{parent.document.title='unexpected'}catch{document.body.dataset.noParent='yes'}
    fetch('https://test.invalid/blocked').catch(()=>document.body.dataset.noFetch='yes');
    </script>`;
  const entry = path.resolve('src/renderer/fixture-card.tsx').replaceAll('\\','/');
  const source = '给你留了三封信，想从哪一站开始读？\n\n' + '```asterium-html\n' + html + '\n```\n\n下次回来，我们还从这里出发。';
  const fixture = `import React from 'react'; import {createRoot} from 'react-dom/client';
    import './styles/themes.css';
    import {MarkdownContent} from './components/chat/MarkdownContent';
    const root = createRoot(document.getElementById('root'));
    window.showBatch = () => root.render(<MarkdownContent creationScope='["chat-id","batch","body","partner-id"]'>{${JSON.stringify(Array.from({length:6},(_,i) => '```asterium-html\n<button>互动 '+i+'</button>\n```').join('\n\n'))}}</MarkdownContent>);
    root.render(<MarkdownContent creationScope='["chat-id","message","body","partner-id"]'>{${JSON.stringify(source)}}</MarkdownContent>);`;
  await build({ configFile:false, logLevel:'error', cacheDir:out, define:{'process.env.NODE_ENV':'"production"'},
    plugins:[{name:'fixture',enforce:'pre',resolveId:id=>id.endsWith('fixture-card.tsx')?entry:null,load:id=>id.endsWith('fixture-card.tsx')?fixture:null}],
    build:{target:'esnext', outDir:out, emptyOutDir:false, lib:{entry,formats:['iife'],name:'CardTest',fileName:()=> 'render.js',cssFileName:'render'},
      rollupOptions:{output:{codeSplitting:false}}} });
  const csp = (await readFile('src/renderer/index.html','utf8')).match(/<meta http-equiv="Content-Security-Policy"[^>]*>/)[0];
  await writeFile(path.join(out,'index.html'), `<!doctype html><html data-theme="dark"><meta charset="utf-8">${csp}<link rel="stylesheet" href="render.css"><style>.creation-web{background:#426694}body{margin:22px 30px;font:16px/1.75 system-ui;color:#38344c}p{margin:15px 0}</style><div id="root"></div><script src="render.js"></script>`);
  const main = path.join(out,'check.cjs');
  await writeFile(main,`
    const {app,protocol,BrowserWindow,ipcMain}=require('electron');
    const {registerCreationFrame,guardCreationNavigation}=require('./frame.cjs');
    protocol.registerSchemesAsPrivileged([{scheme:'asterium-card',privileges:{standard:true}}]);
    app.commandLine.appendSwitch('remote-debugging-port','0');
    app.whenReady().then(async()=>{
      registerCreationFrame(protocol);
      const win=new BrowserWindow({show:false,width:1024,height:740,webPreferences:{preload:require('path').join(__dirname,'preload.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false,offscreen:true}});
      guardCreationNavigation(win.webContents);
      win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      ipcMain.handle('asterium:creation:request',(event,owner,req)=>{
        if(event.senderFrame!==win.webContents.mainFrame||owner.partnerId!=='partner-id'||owner.conversationId!=='chat-id'||req.action!=='readText'||req.target!=='fixture.txt')throw Error('wrong authority');
        return win.webContents.capturePage({x:0,y:0,width:646,height:445},{stayHidden:true}).then(img=>{
          require('fs').writeFileSync(${JSON.stringify(path.join(evidence,'card.png'))},img.toPNG());
          return '读到了';
        });
      });
      win.webContents.on('console-message',e=>console.log(e.message.slice(0,160)));
      win.webContents.on('did-frame-finish-load',()=>{
        const [main,card]=win.webContents.mainFrame.framesInSubtree;
        if(card && card.processId===main.processId)app.exit(3);
      });
      await win.loadFile(require('path').join(__dirname,'index.html'));
      console.log('app-ready');
    });
    app.on('window-all-closed',()=>app.quit()); setTimeout(()=>app.exit(1),45000);
  `);
  const child=spawnTestProcess(electronPath,[main,'--user-data-dir='+path.join(out,'profile')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const closed=once(child,'exit');
  const ready = new Promise((resolve,reject)=>{
    child.stdout.on('data',b=>{ if (b.toString().includes('app-ready')) resolve(); });
    child.once('exit',()=>reject(Error('Window closed before loading')));
  });
  const url=await new Promise((resolve,reject)=>{
    child.stdout.on('data',b=>console.log(b.toString().trim()));
    child.stderr.on('data',b=>{const match=b.toString().match(/ws:\/\/127.0.0.1:\d+\/devtools\/browser\/[\w-]+/);if(match)resolve(match[0]);else console.log(b.toString().slice(-260))});
    child.once('exit',()=>reject(Error('Window closed')));
  });
  await ready;
  const browser=await chromium.connectOverCDP(url);
  try {
    const context=browser.contexts()[0], page=context.pages()[0]??await context.waitForEvent('page');
    page.setDefaultTimeout(12000);
    await page.reload();
    const frame=page.frameLocator('iframe');
    await frame.locator('#next').waitFor();
    assert.equal(await page.locator('iframe').count(),1);
    assert.match(await page.locator('body').innerText(),/下次回来/);
    for(const key of ['no-auto','no-parent','no-fetch'])await frame.locator('body[data-'+key+'=yes]').waitFor();
    assert.ok(await frame.locator('body').evaluate(()=>!globalThis.asteriumAgents&&!globalThis.require&&!globalThis.process&&!globalThis.RTCPeerConnection));
    await page.waitForFunction(()=>document.querySelector('iframe')?.offsetHeight > 140);
    await frame.locator('#next').press('Enter');
    await frame.getByText('日出观测台').waitFor();
    // A mismatched iframe scheme paints an opaque canvas even with transparent computed styles.
    const box = await page.locator('iframe').boundingBox();
    for (const theme of ['dark','light','dark','light']) {
      await page.evaluate(value=>{ document.documentElement.dataset.theme=value; },theme);
      assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),theme);
      const strip = await page.screenshot({scale:'css',clip:{x:Math.round(box.x),y:Math.round(box.y)+30,width:Math.round(box.width),height:1}});
      const pixels = await page.evaluate(async bytes=>{
        const bitmap = await window.createImageBitmap(new Blob([Uint8Array.from(bytes)],{type:'image/png'}));
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        const ctx = canvas.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(bitmap,0,0);
        bitmap.close();
        return [10,Math.floor(canvas.width/2),canvas.width-10].map(x=> Array.from(ctx.getImageData(x,0,1,1).data));
      },Array.from(strip));
      const backdrop = [66,102,148,255];
      assert.deepEqual(pixels,[backdrop,[246,244,252,255],backdrop],theme+' card and transparent margins');
      assert.equal(await frame.locator('#where').innerText(),'日出观测台');
    }
    await frame.locator('#read').press('Enter');
    await frame.getByText('读到了').waitFor();
    // Explicitly wait for the IDB transaction, including the card-to-parent port hop.
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const request=window.indexedDB.open('asterium.chat.creations');
      request.onsuccess=()=>{
        const db=request.result;
        function check(remaining){
          const saved=db.transaction('progress').objectStore('progress').getAll();
          saved.onsuccess=()=>{
            if(saved.result.includes('1')){db.close();resolve();return}
            if(!remaining){db.close();reject(Error('Missing saved state'));return}
            window.setTimeout(()=>check(remaining-1),40);
          };
        }
        check(50);
      };
    }));
    await page.reload();
    await frame.locator('#where').waitFor();
    assert.equal(await frame.locator('#where').innerText(),'日出观测台');
    await page.evaluate(()=>window.showBatch());
    await page.waitForFunction(()=>document.querySelectorAll('iframe').length===3);
    await page.waitForFunction(()=>document.querySelectorAll('.creation-web > button').length===3);
    // Observer callbacks can start the six works in any order. Verify the work we actually resume.
    const pausedIndex = await page.locator('.creation-web').evaluateAll(items=>items.findIndex(item=>item.querySelector('button')));
    assert.ok(pausedIndex >= 0);
    const pausedWork = page.locator('.creation-web').nth(pausedIndex);
    await pausedWork.getByText('继续互动').click();
    await pausedWork.frameLocator('iframe').getByText('互动 '+pausedIndex).waitFor();
    assert.equal(await page.locator('iframe').count(),3);
    await page.evaluate(()=>{document.documentElement.style.fontSize='22px'; document.body.style.fontSize='22px'; document.documentElement.dataset.theme='dark';});
    await pausedWork.frameLocator('iframe').locator('body').evaluate(async body=>{
      for(let i=0;i<30;i++){
        if(getComputedStyle(body).fontSize==='22px')return;
        await new Promise(resolve=>requestAnimationFrame(resolve));
      }
      throw Error('Theme did not reach the frame');
    });
    console.log('Frame isolation, buttons, preload ownership and persisted state passed',evidence);
  } catch (error) { console.error(error); throw error; }
  finally {
    await Promise.all(browser.contexts().flatMap(ctx=>ctx.pages().map(p=>p.close().catch(()=>undefined))));
    await browser.close();
    assert.equal((await closed)[0],0);
  }
});
