// Local Chromium + fixture RPCs only. Exercise the same public interactions as staff.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({check,pageFor,output}){
  await check('Grid: delayed catalog shows only a bounded preview, no false empty result or preview edits',async()=>{
    const p=await pageFor('Master_Products.html');
    await p.evaluate(()=>{
      const orig=respond;respond=(fn,args)=>fn==='getProductCatalogPage'?{
        cursorMode:true,products:Array.from({length:100},(_,i)=>({...fixtureProduct,productCode:i?'L'+i:'P1',id:i?'L'+i:'P1',productName:'Preview part',currentStock:3}))
      }:orig(fn,args);
      apiHold='getAllProducts';apiCalls=[];productCatalogLoaded=false;productsCache=[];loadTable(true);
    });
    await p.waitForFunction(()=>productPreview&&productsCache.length===100);
    assert.equal(await p.locator('#productBody .edit').count(),0);
    assert.equal(await p.locator('#productBody').evaluate(b=>b.inert),false);
    assert.equal(await p.locator('.table-wrap .syy-loading-overlay').count(),0);
    assert.equal(await p.locator('#btnProductExport').isDisabled(),true);
    await p.evaluate(()=>openViewModal('P1'));
    assert.equal(await p.innerText('#viewProductName'),'Preview part');
    assert.equal(await p.locator('#viewEdit').isVisible(),false);
    await p.evaluate(()=>{document.getElementById('tableSearchInput').value='absent';onSearchInput();});
    await p.waitForFunction(()=>!filteredProducts.length);
    assert.match(await p.innerText('#productBody'),/กำลังค้นหา/);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});
    await p.waitForFunction(()=>!productPreview&&productCatalogLoaded);
    assert.equal(await p.evaluate(()=>productsCache.length),1);
    assert.equal(await p.innerText('#viewProductName'),'Test Part');
    assert.match(await p.innerText('#viewProductPriceRow'),/10 ชิ้น/);
    assert.equal(await p.locator('#viewEdit').isVisible(),true);
    assert.equal(await p.evaluate(()=>apiCalls.filter(c=>c.fn==='getProductCatalogPage').length),1);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Grid: product search, read-only details, current car names and edit during delayed choices',async()=>{
    const p=await pageFor('Master_Products.html');
    await p.evaluate(()=>{
      Object.assign(productsCache[0],{zoneId:'Z1',zoneName:'Warehouse 7',carIds:['C1','C2'],carModel:'Isuzu, Volvo'});
      applyMasterDeltaToProduct({kind:'cars',item:{id:'C2',Brand:'Ford',Model:'Ranger',Model_Code:'R7',Year:2020}});
      apiHold='getAllMasterDropdowns';productMastersReady=false;
    });
    await p.fill('#tableSearchInput','warehouse 7');await p.waitForTimeout(160);
    await p.locator('#productBody td.product-name-cell').first().dblclick();
    assert.match(await p.innerText('#viewStorage'),/Warehouse 7/);
    assert.match(await p.innerText('#viewCars'),/Ford Ranger.*R7/);
    assert.equal(await p.locator('#viewCars div').count(),2);
    await p.evaluate(()=>applyStockDeltaToProductPage([{productCode:'P1',currentStock:27}]));
    assert.match(await p.innerText('#viewProductPriceRow'),/27 ชิ้น/);
    await p.click('#viewEdit');assert.equal(await p.inputValue('#inp_productName'),'Test Part');
    await p.fill('#inp_productName','Draft name');
    await p.evaluate(()=>handleSubmit({preventDefault(){}}));
    assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='saveProduct')),false);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(()=>productMastersReady);
    assert.equal(await p.inputValue('#inp_productName'),'Draft name');assert.equal(await p.inputValue('#inp_zoneId'),'Z1');
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Grid: reorder, pin, resize, keyboard detail, persistence and independent Excel scopes',async()=>{
    const p=await pageFor('Master_Brands.html');
    const populate=()=>{cache=Array.from({length:58},(_,i)=>({id:String(i).padStart(5,'0'),Name:i===1?'=2+2':i%2?'Honda':'Toyota'}));renderRows();};
    await p.evaluate(populate);
    await p.selectOption('.syy-display-pager select','25');
    const count=await p.evaluate(()=>apiCalls.length);
    await p.locator('.syy-grid-tools button').first().click();
    const d=p.locator('dialog.syy-grid-dialog');
    await d.locator('.sg-item').nth(1).locator('button').first().click();
    await d.locator('select').first().selectOption('left');
    await d.locator('.sg-primary').click();
    const tr=p.locator('#tbodyMain tr').first();
    assert.equal(await tr.locator('td').nth(1).innerText(),'Toyota');
    assert.equal(await tr.locator('.sg-pinned').innerText(),'Toyota');
    await p.locator('#theadMain .sg-grip').first().dblclick({force:true});
    await tr.press('Enter');assert.match(await d.innerText(),/Toyota/);await p.keyboard.press('Escape');
    await p.fill('#searchInput','Toyota');await p.waitForFunction(()=>document.getElementById('tbodyMain').rows.length===25&&document.getElementById('filterInfo').innerText.includes('29'));
    for(const [scope,n] of [['page',25],['filtered',29],['all',58]]){
      await p.locator('.syy-grid-tools button').last().click();await d.locator('input[value="'+scope+'"]').check();
      const downloaded=p.waitForEvent('download');await d.locator('.sg-primary').click();const file=await downloaded;
      const xml=fs.readFileSync(await file.path(),'utf8');
      assert.equal((xml.match(/<row r=/g)||[]).length,n+1);
      assert(xml.indexOf('>Toyota<')<xml.indexOf('>00000<'));assert(!xml.includes('<f>'));
      if(scope==='all'){assert(xml.includes('>=2+2<'));await file.saveAs(path.join(output,'grid-fixture.xlsx'));}
    }
    assert.equal(await p.evaluate(()=>apiCalls.length),count);
    await p.reload();await p.waitForFunction(()=>masterDataLoaded);await p.evaluate(populate);
    assert.equal(await tr.locator('td').nth(1).innerText(),'Toyota');
    await p.locator('.syy-grid-tools button').first().click();await d.locator('footer button').first().click();await d.locator('.sg-primary').click();
    assert.equal(await tr.locator('td').nth(1).innerText(),'00000');
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Grid: dashboard full Excel retains product references and numeric amounts without another request',async()=>{
    const p=await pageFor('index.html');
    await p.locator('#dashMode').click();
    const count=await p.evaluate(()=>apiCalls.length);
    await p.click('#btnDashExport');
    const d=p.locator('dialog.syy-grid-dialog');
    await d.locator('input[value="all"]').check();
    await d.locator('input[type="checkbox"]').uncheck();
    const download=p.waitForEvent('download');
    await d.locator('.sg-primary').click();
    const xml=fs.readFileSync(await (await download).path(),'utf8');
    assert.match(xml,/>A \(Rack R1\)</);assert.match(xml,/>PN1</);assert.match(xml,/<v>200<\/v>/);
    assert.equal(await p.evaluate(()=>apiCalls.length),count);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Grid: quotation details by touch and double click use the matching row, never open an editor or write',async()=>{
    const p=await pageFor('Quotation.html');
    await p.evaluate(()=>{
      quotations=[1,2].map(n=>({id:'Q'+n,quoteNo:'QT00'+n,quoteDate:'2026-10-03',customerName:'Buyer '+n,
        grandTotal:n*500,status:'ร่าง',items:[{productCode:'P'+n,productName:'Part '+n,qty:n,unitPrice:500}]}));
      renderList();apiCalls=[];
    });
    const d=p.locator('#quoteView.active #printArea');
    await p.locator('#listBody [data-grid-view]').nth(1).click();
    assert.match(await d.innerText(),/Part 2/);await p.keyboard.press('Escape');
    await p.locator('#listBody tr').first().locator('td').nth(2).dblclick();
    assert.match(await d.innerText(),/Part 1/);await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(()=>apiCalls.length),0);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Grid: rapid paging drops only queued images from older pages and handles missing gallery arrays',async()=>{
    const p=await pageFor('Master_Products.html','viewer');
    const result=await p.evaluate(()=>{
      const stamp=productImageStamp(),url='https://images.invalid/';
      activeImagePreloads=4;
      warmProductImages([{imageUrls:[url+'a',url+'b']}],stamp);
      warmProductImages([{}, {imageUrl:url+'c'}, {imageUrls:[url+'c']}],stamp);
      return {queue:productImageQueue,old:productImageWarmUrls.has(url+'a')};
    });
    assert.deepEqual(result,{queue:['https://images.invalid/c'],old:false});
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Grid: 1000/5000/10000 catalog lookup and pagination use no further product reads',async()=>{
    const p=await pageFor('Master_Products.html','viewer');
    const metrics=await p.evaluate(()=>{
      apiCalls=[];
      return [1000,5000,10000].map(n=>{
        productsCache=Array.from({length:n},(_,i)=>({...fixtureProduct,id:'T'+i,productCode:'T'+i,barcode:i%2?'A':'B'}));
        indexProducts();currentPage=1;const search=document.getElementById('tableSearchInput'),mode=document.getElementById('productSearchMode');
        mode.value='barcode';search.value='A';const t=performance.now();filterAndRenderTable();
        const t1=performance.now();nextPage();const t2=performance.now();openViewModal('T99');const t3=performance.now();closeModal('viewProductModal');
        return {n,matches:filteredProducts.length,page:currentPage,searchMs:t1-t,pageMs:t2-t1,detailMs:t3-t2,reads:apiCalls.filter(x=>x.fn==='getAllProducts').length};
      });
    });
    for(const r of metrics){assert.equal(r.matches,r.n/2);assert.equal(r.page,2);assert.equal(r.reads,0);}
    fs.writeFileSync(path.join(output,'grid-timing.json'),JSON.stringify(metrics,null,2));
    assert.deepEqual(p.errors,[]);await p.close();
  });
};
