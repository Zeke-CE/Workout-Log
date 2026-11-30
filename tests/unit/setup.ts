// The app reads these elements by id at runtime (status lines and the like); give them a home in jsdom.
document.body.innerHTML = ['warn', 'tstatus', 'bstatus', 'dstatus', 'hstatus', 'estatus', 'tshare']
  .map(id => `<p id="${id}"></p>`).join('');
