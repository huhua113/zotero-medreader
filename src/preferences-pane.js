// Zotero loads pane scripts before inserting the preference markup. Capture
// the load event on the pane root without relying on an inline handler.
document.addEventListener('load',function medReaderPaneLoaded(event){
  if(event.target?.id!=='mr-qk-prefs')return;
  document.removeEventListener('load',medReaderPaneLoaded,true);
  Zotero.MedReaderQKPrefs?.mount(event.target);
},true);
