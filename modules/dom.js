// 37°NAV — 核心 DOM 节点访问器
const byId = (id) => document.getElementById(id);

export const DOM = {
  get appBody()            { return byId('app-body'); },
  get clock()              { return byId('simple-clock'); },
  get date()               { return byId('date-text'); },
  get clockZone()          { return byId('clock-zone'); },
  get searchInput()        { return byId('search-input'); },
  get searchSection()      { return byId('search-section'); },
  get searchSubmit()       { return byId('search-submit'); },
  get searchWrapper()      { return byId('search-wrapper'); },
  get engineBtn()          { return byId('engine-btn'); },
  get engineIcon()         { return byId('engine-icon'); },
  get enginePicker()       { return byId('engine-picker'); },
  get topBar()             { return byId('top-bar'); },
  get settingsBtn()        { return byId('settings-btn'); },
  get tasksBtn()           { return byId('tasks-btn'); },
  get zenModeBtn()         { return byId('focus-btn'); },
  get quickToolsBtn()      { return byId('grid-view-btn') || byId('quick-tools-btn'); },
  get rightPanel()         { return byId('right-panel'); },
  get bottomLeftControls() { return byId('bottom-left-controls'); },
  get bottomRightDivider() { return document.querySelector('#bottom-right-controls .bottom-right-divider'); },
  get toolsPanelMount()    { return byId('tools-panel-mount'); },
  get toastContainer()     { return byId('toast-container'); },
  get settingsModalMount() { return byId('settings-modal-mount'); },
  get tasksPanelMount()    { return byId('tasks-panel-mount'); },
};
