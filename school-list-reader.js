(() => {
  let ocrLibrary;
  async function getWorker() {
    if (!window.Tesseract) {
      if (!ocrLibrary) ocrLibrary = new Promise((resolve,reject) => {
        const tag = document.createElement('script');
        tag.src = '/vendor/list-reader/ocr.min.js';
        tag.onload = resolve;
        tag.onerror = () => { ocrLibrary = null; tag.remove(); reject(Error('No pudimos cargar el lector de imágenes. Revisá tu conexión.')); };
        document.head.append(tag);
      });
      await ocrLibrary;
    }
    return window.Tesseract.createWorker('spa',1,{
      workerBlobURL:false,
      workerPath:location.origin+'/vendor/list-reader/worker.min.js',
      corePath:location.origin+'/vendor/list-reader/tesseract-core-lstm.wasm.js',
      langPath:location.origin+'/vendor/list-reader'
    });
  }
  async function read(file, progress) {
    let worker, pdf;
    async function recognize(image) {
      worker ||= await getWorker();
      return (await worker.recognize(image)).data.text;
    }
    try {
      if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return await recognize(file);
      const base = '/vendor/list-reader/';
      const lib = await import(base+'pdf.min.mjs');
      lib.GlobalWorkerOptions.workerSrc = base+'pdf.worker.min.mjs';
      pdf = await lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise;
      if (pdf.numPages > 12) throw Error('Elegí un PDF de hasta 12 páginas.');
      const lines = [];
      for (let n=1; n<=pdf.numPages; n++) {
        progress('Leyendo página '+n+' de '+pdf.numPages+'…');
        const page = await pdf.getPage(n);
        const text = (await page.getTextContent()).items.map(item => (item.str || '')+(item.hasEOL?'\n':' ')).join('');
        if (text.trim().length >= 8) lines.push(text);
        else {
          const size = page.getViewport({scale:1});
          const viewport = page.getViewport({scale:Math.min(2.2,2200/Math.max(size.width,size.height))});
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
          lines.push(await recognize(canvas));
          canvas.width = canvas.height = 0;
        }
        page.cleanup();
      }
      return lines.join('\n');
    } finally { await worker?.terminate(); await pdf?.destroy(); }
  }
  window.readSchoolList = read;
})();
