(() => {
  'use strict';

  const STORAGE_KEY = 'greensync.gs1.mqtt.v3';
  const LEGACY_STORAGE_KEY = 'greensync.gs1.no-legacy-import';
  const Config = window.SmartFarmConfig;
  const REGISTRY = Config.REGISTRY;
  const Vision = window.GreenSyncVision;
  let cameraResult = Vision.normalize(null);

  const DEVICE_META = {
    light: {
      label: 'Đèn trồng cây',
      toggleId: 'lightToggle',
      statusId: 'lightControlStatus',
      rowSelector: '[data-device="light"]',
      icon: 'fa-lightbulb',
    },
    pump: {
      label: 'Bơm tưới nước',
      toggleId: 'pumpToggle',
      statusId: 'pumpControlStatus',
      rowSelector: '[data-device="pump"]',
      icon: 'fa-faucet-drip',
    },
    ricePump: {
      label: 'Máy bơm thuốc',
      toggleId: 'ricePumpToggle',
      statusId: 'ricePumpControlStatus',
      rowSelector: '[data-device="ricePump"]',
      icon: 'fa-faucet-drip',
    },
    fan: {
      label: 'Quạt điều hòa',
      toggleId: 'fanToggle',
      statusId: 'fanControlStatus',
      rowSelector: '[data-device="fan"]',
      icon: 'fa-fan',
    },
  };

  const DEFAULT_STATE = {
    config: Config.defaults(),
    sensors: {
      temperature: null,
      humidity: null,
      light: null,
      soilOne: null,
      soilTwo: null,
      co2Ppm: null,
      lightLux: null,
      updatedAt: null,
    },
    controls: {
      iotMode: false,
      light: false,
      pump: false,
      ricePump: false,
      fan: false,
      doorOpen: null,
      doorSyncFan: false,
      autoLight: false,
      autoPump: false,
      autoFan: false,
    },
    thresholds: {
      lightOn: 3,
      lightOff: 5,
      soilDry: 40,
      pumpDuration: 5,
      fanOn: 42,
      fanOff: 26,
    },
    irrigation: {
      mode: 'moisture',
      days: [0, 1, 2, 3, 4, 5, 6],
      slots: [{ time: '08:00', seconds: 5 }, { time: '17:00', seconds: 5 }],
    },
    cameraUrl: '',
    history: [],
    alerts: [],
    alertsByDate: {},
    ui: {
      alertDate: '',
    },
  };

  const CHART_SERIES = [
    { key: 'temperature', color: '#dc2626', normalize: (value) => clamp(((value - 10) / 35) * 100, 0, 100) },
    { key: 'humidity', color: '#2563eb', normalize: (value) => clamp(value, 0, 100) },
    { key: 'light', color: '#f59e0b', normalize: (value) => clamp(value, 0, 100) },
    { key: 'soilAverage', color: '#16a34a', normalize: (value) => clamp(value, 0, 100) },
  ];

  const HISTORY_LIMIT = 240;
  const ALERT_LIMIT = 36;
  const PUMP_COOLDOWN_MS = 60_000;
  const SENSOR_ALERT_COOLDOWN_MS = 75_000;
  const SMART_FARM_PING = 'ARE U HERE';
  const SMART_FARM_PONG = 'HERE';
  const SMART_FARM_SYNC_REQUEST = 'SYNC_REQUEST';
  const SMART_FARM_SYNC_GUARD_MS = 2500;
  const SMART_FARM_HEARTBEAT_MS = 5000;
  const SMART_FARM_TIMEOUT_MS = 15000;
  const MQTT_HEALTH_CHECK_MS = 3000;

  let demoDataActive = false;
  let storageError = false;
  let state = loadState();
  let elements = {};
  let mqttClient = null;
  let gsNonce = '';
  let gsBoot = '';
  let gsLastProof = 0;
  let gsLastSnapshot = 0;
  let gsPending = new Map();
  let gsLightScale = null;
  let gsLastThresholdEdit = 0;
  let gsRain = null;
  let gsStatusOutputs = {light:null,pump:null,fan:null,ricePump:null};
  const gsReady = () => Boolean(mqttConnected && mqttSubscribed && gsBoot && gsLastProof && Date.now()-gsLastProof < 15000 && gsLastSnapshot && Date.now()-gsLastSnapshot < 15000);
  function gsReset() {
    gsNonce = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2,'0')).join('');
    gsBoot = ''; gsLastProof = 0; gsLastSnapshot = 0; gsPending.clear(); gsLightScale=null;
    gsStatusOutputs = {light:null,pump:null,fan:null,ricePump:null};
    state.controls.doorOpen = null; state.controls.doorSyncFan = false;
    gsRain = null; renderRainDelay();
    cameraResult = Vision.normalize({status:"no_data"});
    renderCamera();
    state.controls.autoLight = state.controls.autoPump = state.controls.autoFan = false;
    state.sensors = Config.clone(DEFAULT_STATE.sensors);
    state.controls.iotMode = false;
    state.controls.light = state.controls.pump = state.controls.fan = state.controls.ricePump = false;
    webPumpOn = false;
    window.clearTimeout(autoPumpTimer); autoPumpTimer = null; autoPumpStarted = false;
    invalidateEspModeConfirmation();
    renderControls(); renderMode(); renderAutomation(); renderDoorControls(); renderSensorCards(); gsAvailability();
  }
  function gsAvailability() {
    const ready = gsReady();
    const manual = ready && state.controls.iotMode;
    Object.entries(DEVICE_META).forEach(([key,meta]) => { const el=elements[meta.toggleId]; if(el)el.disabled=!manual||gsStatusOutputs[key]===null; });
    for(const key of ['modeEspAuto','modeIotManual']) if(elements[key])elements[key].disabled=!ready;
    for(const key of ['autoLightToggle','autoPumpToggle','autoFanToggle']) if(elements[key])elements[key].disabled=!manual;
    for(const key of ['doorSyncToggle','doorOpenButton','doorCloseButton']) if(elements[key])elements[key].disabled=!ready;
    for(const key of ['lightOnThreshold','lightOffThreshold','soilDryThreshold','pumpDurationSeconds','fanOnThreshold','fanOffThreshold']) if(elements[key])elements[key].disabled=!ready;
    const banner=document.getElementById('gsSafety'), text=document.getElementById('gsSafetyText');
    if(banner){banner.dataset.online=String(ready);banner.dataset.live=String(ready);}
    if(text)text.textContent=ready?'Đã nhận xác nhận GS1 từ YOLO UNO. R2 đèn · R3 bơm tưới nước · R4 quạt · R1 máy bơm thuốc. Trạng thái là xác nhận lệnh relay, không phải cảm biến phản hồi tải.':'Đang chờ firmware GS1 và trạng thái mới. Lệnh điều khiển bị khóa; không cần đổi dây.';
    const save=document.querySelector('#irrigationForm button[type=submit]');if(save)save.disabled=!ready;
    const activate=document.getElementById('activateEspIrrigation');if(activate&&!ready)activate.disabled=true;
  }

  let mqttConnected = false;
  let mqttGeneration = 0;
  let mqttSubscribed = false;
  let subscriptionVersion = 0;
  let incomingRoutes = new Map();
  let webPumpOn = false;
  let settingsDraft = null;
  let settingsTrigger = null;
  let settingsGroup = null;
  let noticeTimer = null;
  let smartFarmConnected = false;
  let smartFarmLastSeenAt = 0;
  let smartFarmSyncRequestedAt = 0;
  let smartFarmHeartbeatTimer = null;
  let pendingMessages = [];
  let alertThrottle = new Map();
  let autoPumpTimer = null;
  let autoPumpStarted = false;
  let lastPumpCycleAt = 0;
  let irrigationDirty = false;
  let irrigationPending = null;
  let irrigationAckTimer = null;
  let espConfirmedManualMode = null;
  let espActivationState = 'idle';
  let espActivationTimer = null;
  let espIrrigationConfig = null;
  let espClockReady = false;

  const SENSOR_KEYS = Object.keys(REGISTRY).filter((key) => REGISTRY[key].sensor);
  const THRESHOLD_KEYS = Object.keys(REGISTRY).filter((key) => REGISTRY[key].type === 'threshold');
  const SETTINGS_GROUPS = {
    sensors: { title: 'Cảm biến', keys: SENSOR_KEYS },
    temperature: { title: 'Nhiệt độ', keys: ['temperature'] },
    humidity: { title: 'Độ ẩm không khí', keys: ['humidity'] },
    lightSensor: { title: 'Ánh sáng', keys: ['lightSensor','lightLux'] },
    soil: { title: 'Độ ẩm đất', keys: ['soilOne'] },
    soilOne: { title: 'Đất khu A', keys: ['soilOne'] },
    soilTwo: { title: 'Không lắp cảm biến thứ hai', keys: [] },
    controls: { title: 'Điều khiển và chế độ', keys: ['mode', 'light', 'pump', 'fan', 'ricePump'] },
    light: { title: 'Đèn trồng cây', keys: ['light'] },
    pump: { title: 'Bơm tưới nước', keys: ['pump'] },
    ricePump: { title: 'Máy bơm thuốc', keys: ['ricePump'] },
    fan: { title: 'Quạt điều hòa', keys: ['fan'] },
    automation: { title: 'Luật vận hành', keys: THRESHOLD_KEYS },
    ruleLight: { title: 'Luật bật/tắt đèn', keys: ['lightOn', 'lightOff'] },
    rulePump: { title: 'Luật tưới nước', keys: ['soilDry', 'pumpDuration'] },
    ruleFan: { title: 'Luật bật/tắt quạt', keys: ['fanOn', 'fanOff'] },
    irrigation: { title: 'Tưới tự động trên YOLO UNO', keys: ['irrigation', 'irrigationStatus', 'clock', 'mode', 'soilDry', 'pumpDuration'] },
    camera: { title: 'Luồng camera', keys: [] },
    connection: { title: 'Kết nối MQTT', keys: ['presence'] },
  };

  function initSettings() {
    // One configuration hub in the Settings tab. Avoid injecting duplicate gear buttons.
    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-settings]');
      if (!trigger) return;
      event.preventDefault();
      event.stopPropagation();
      openSettings(trigger.dataset.settings, trigger);
    });
    const dialog = document.getElementById('settingsDialog');
    const close = () => dialog.close();
    document.getElementById('closeSettings').addEventListener('click', close);
    document.getElementById('cancelSettings').addEventListener('click', close);
    dialog.addEventListener('close', () => {
      settingsDraft = null;
      document.body.classList.remove('settings-open');
      settingsTrigger?.focus();
    });
    dialog.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const focusable = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')]
        .filter((element) => element.getClientRects().length);
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    });
    document.getElementById('settingsForm').addEventListener('submit', saveSettings);
    const fields = document.getElementById('settingsFields');
    fields.addEventListener('input', updateSettingsDraft);
    fields.addEventListener('change', updateSettingsDraft);
    fields.addEventListener('click', (event) => {
      const add = event.target.closest('[data-add-alias]');
      const remove = event.target.closest('[data-remove-alias]');
      if (add) {
        settingsDraft.config.bindings[add.dataset.addAlias].aliases.push({ kind: 'channel', value: '' });
        renderSettingsFields();
        fields.querySelector(`[data-binding="${add.dataset.addAlias}"] .binding-ref:last-of-type input`)?.focus();
      }
      if (remove) {
        settingsDraft.config.bindings[remove.dataset.removeAlias].aliases.splice(Number(remove.dataset.index), 1);
        renderSettingsFields();
        fields.querySelector(`[data-add-alias="${remove.dataset.removeAlias}"]`)?.focus();
      }
    });
  }

  function openSettings(group, trigger) {
    settingsGroup = group;
    settingsTrigger = trigger;
    settingsDraft = { config: Config.clone(state.config), cameraUrl: state.cameraUrl };
    document.getElementById('settingsTitle').textContent = `Cấu hình · ${SETTINGS_GROUPS[group].title}`;
    document.getElementById('settingsError').hidden = true;
    renderSettingsFields();
    document.body.classList.add('settings-open');
    document.getElementById('settingsDialog').showModal();
  }

  function settingsField(label, control, errorKey) {
    const id = `settings-error-${errorKey.replace(/[^a-zA-Z0-9]/g, '-')}`;
    return `<div class="settings-field"><label>${escapeHtml(label)}${control.replace(/<(input|select|textarea)\b/, `<$1 aria-describedby="${id}"`)}</label><small id="${id}" class="settings-field-error" data-error-for="${errorKey}"></small></div>`;
  }

  function renderSettingsFields() {
    const config = settingsDraft.config;
    const html = [];
    if (settingsGroup === 'connection') {
      html.push('<p class="configuration-hint"><strong>OhStem MQTT · GreenSync GS1</strong><br>Username được cố định là <strong>greensync</strong> để khớp firmware YOLO UNO. Máy chủ: mqtt.ohstem.vn; trình duyệt WSS: 8084.</p>');
    }
    if (settingsGroup === 'camera') {
      html.push(settingsField('IP camera trong mạng nội bộ', `<input data-camera-url type="text" inputmode="url" value="${escapeHtml(settingsDraft.cameraUrl || '')}" placeholder="192.168.1.50">`, 'cameraUrl'));
      html.push('<p class="configuration-hint">Nhập IP hoặc http://IP/stream. Video mở trong tab riêng. Để trống nếu chưa biết IP.</p>');
    }
    SETTINGS_GROUPS[settingsGroup].keys.forEach(key=>{
      if(!REGISTRY[key])return;
      html.push(`<p class="configuration-hint"><strong>${escapeHtml(REGISTRY[key].label)}</strong> · ${escapeHtml(REGISTRY[key].channel)} (cố định)</p>`);
    });
    html.push('<p class="configuration-hint">Ánh xạ cố định để tránh bật nhầm thiết bị. Không thay đổi cổng phần cứng.</p>');
    document.getElementById('settingsFields').innerHTML = html.join('');
  }

  function updateSettingsDraft(event) {
    if(event.target.hasAttribute('data-camera-url')) settingsDraft.cameraUrl=event.target.value;
  }

  function renderTopicPreviews() {
    document.querySelectorAll('[data-preview]').forEach((element) => {
      const binding = settingsDraft.config.bindings[element.dataset.preview];
      const index = Number(element.dataset.index);
      const ref = index ? binding.aliases[index - 1] : binding;
      element.textContent = `Topic thực tế: ${Config.resolve(settingsDraft.config, ref) || '—'}${ref.kind === 'channel' && settingsDraft.config.provider === 'ohstem' && !settingsDraft.config.username ? ' (nhập username trong Kết nối)' : ''}`;
    });
  }

  function showSettingsErrors(errors) {
    document.querySelectorAll('[data-error-for]').forEach((element) => { element.textContent = errors[element.dataset.errorFor] || ''; });
    document.querySelectorAll('#settingsFields [aria-describedby]').forEach((input) => {
      input.setAttribute('aria-invalid', String(Boolean(document.getElementById(input.getAttribute('aria-describedby'))?.textContent)));
    });
    const summary = document.getElementById('settingsError');
    summary.hidden = !Object.keys(errors).length;
    summary.textContent = Object.values(errors)[0] || '';
    document.querySelector('#settingsFields [aria-invalid="true"]')?.focus();
  }

  function saveSettings(event) {
    event.preventDefault();
    const draft = settingsDraft;
    const config = Config.normalize(draft.config);
    if (settingsGroup === 'connection') config.configured = true;
    const errors = settingsGroup === 'camera' ? {} : Config.validate(config);
    const cameraUrl = settingsGroup === 'camera' ? Vision.streamUrl(draft.cameraUrl) : state.cameraUrl;
    if (settingsGroup === 'camera' && cameraUrl === null) errors.cameraUrl = 'Nhập IP nội bộ hợp lệ, ví dụ 192.168.1.50, hoặc http://192.168.1.50/stream.';
    const mqttChanged = JSON.stringify(config) !== JSON.stringify(state.config);
    if (mqttChanged && (webPumpOn || autoPumpStarted || state.controls.ricePump || gsPending.get('ricePump')?.value === true)) errors.connection = 'Tắt bơm qua cấu hình hiện tại trước khi đổi kết nối hoặc channel.';
    if (Object.keys(errors).length) { showSettingsErrors(errors); return; }
    const candidate = { ...state, config, cameraUrl };
    if (mqttChanged) {
      candidate.sensors = Config.clone(DEFAULT_STATE.sensors);
      candidate.history = [];
      candidate.controls = { ...state.controls, iotMode: false, light: false, pump: false, ricePump: false, fan: false, autoLight: false, autoPump: false, autoFan: false };
    }
    if (!persistState(candidate)) {
      showSettingsErrors({ storage: 'Không lưu được cấu hình. Kiểm tra bộ nhớ trình duyệt rồi thử lại.' });
      return;
    }
    if (mqttChanged) {
      disconnectMqtt();
      window.clearTimeout(autoPumpTimer);
      autoPumpTimer = null;
      autoPumpStarted = false;
      lastPumpCycleAt = 0;
      alertThrottle.clear();
    }
    const cameraChanged = state.cameraUrl !== candidate.cameraUrl;
    state = candidate;
    renderAll();
    renderConfiguration();
    if (cameraChanged) {renderCamera({ forceReload: true });window.dispatchEvent(new Event('greensync:camera-changed'));}
    if (mqttChanged) connectMqtt();
    document.getElementById('settingsDialog').close();
    notifySettings('Đã lưu cấu hình trên trình duyệt này.');
  }

  function renderConfiguration() {
    const configured = state.config.configured;
    document.getElementById('connectionHint').textContent = `${state.config.url} · Username cố định: greensync · ${Config.baseTopic(state.config)}`;
    const map = document.getElementById('topicMap');
    map.replaceChildren();
    Object.entries(REGISTRY).forEach(([key, meta]) => {
      if (!Config.active(state.config, key)) return;
      const item = document.createElement('span');
      item.textContent = `${meta.label}: ${Config.topics(state.config, key).join(', ')}`;
      map.append(item);
    });
    document.querySelectorAll('.controls-panel input, .controls-panel [data-mode], .automation-list input').forEach((input) => { input.disabled = !configured || !gsReady(); });
    const irrigationEnabled = configured && state.config.features.irrigation;
    document.querySelectorAll('#irrigationForm input, #irrigationForm button').forEach((input) => { input.disabled = !irrigationEnabled; });
    if (irrigationEnabled) renderIrrigation();
    else irrigationStatus('Chưa bật hỗ trợ tưới trên YOLO UNO. Cấu hình bằng bánh răng của khối.');
    renderEspIrrigationMode();
    gsAvailability();
  }

  function notifySettings(message, error = false) {
    const element = document.getElementById('settingsNotice');
    if (!element) return;
    element.hidden = false;
    element.classList.toggle('is-error', error);
    element.textContent = message;
    window.clearTimeout(noticeTimer);
    if (!error) noticeTimer = window.setTimeout(() => { element.hidden = true; }, 6000);
  }

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    bindElements();
    hydrateInputs();
    bindEvents();
    bindIrrigation();
    initSettings();
    renderAll();
    renderConfiguration();
    updateClock();
    connectMqtt();
    if (storageError) notifySettings('Không đọc được cấu hình đã lưu. Kiểm tra bộ nhớ trình duyệt.', true);

    window.setInterval(updateClock, 1000);
    window.setInterval(() => runFrontendAutomation('timer'), 4000);
    window.setInterval(checkMqttConnectionHealth, MQTT_HEALTH_CHECK_MS);
    window.addEventListener('resize', drawEnvironmentChart);
    window.addEventListener('greensync:bridge-missing-sensors',(event)=>{
      if(state.config.provider!=='greensync')return;
      const allowed=new Set(['temperature','humidity','soilOne','soilTwo','light']);
      let changed=false;
      for(const key of event.detail?.keys||[]){
        if(allowed.has(key)&&state.sensors[key]!==null){state.sensors[key]=null;changed=true;}
      }
      if(changed){saveState();renderSensorCards();drawEnvironmentChart();}
    });
    document.querySelector('.environment-panel')?.addEventListener('toggle', (event) => {
      if (event.currentTarget.open) drawEnvironmentChart();
    });
  }

  function bindElements() {
    [
      'mqttConnectionStatus',
      'mqttDetail',
      'clockValue',
      'temperatureValue',
      'temperatureGauge',
      'temperatureStatus',
      'humidityValue',
      'humidityGauge',
      'humidityStatus',
      'lightValue',
      'lightGauge',
      'lightStatus',
      'soilAverageValue',
      'soilGauge',
      'soilStatus',
      'soilOneValue',
      'soilTwoValue',
      'co2PpmValue', 'co2PpmStatus', 'lightLuxValue', 'lightLuxStatus',
      'cropConditionValue',
      'lastUpdatedValue',
      'environmentChart',
      'simulateDataButton',
      'modeEspAuto',
      'modeIotManual',
      'lightToggle',
      'pumpToggle',
      'ricePumpToggle',
      'fanToggle',
      'lightControlStatus',
      'pumpControlStatus',
      'ricePumpControlStatus',
      'fanControlStatus',
      'doorSyncToggle',
      'rainDelayToggle',
      'rainDelayDemo',
      'rainDelayStatus',
      'doorOpenButton',
      'doorCloseButton',
      'doorStatus',
      'autoLightToggle',
      'autoPumpToggle',
      'autoFanToggle',
      'lightOnThreshold',
      'lightOffThreshold',
      'soilDryThreshold',
      'pumpDurationSeconds',
      'fanOnThreshold',
      'fanOffThreshold',
      'lightOnThresholdValue',
      'lightOffThresholdValue',
      'soilDryThresholdValue',
      'fanOnThresholdValue',
      'fanOffThresholdValue',
      'cameraStatus',
      'cameraIpText',
      'aiVisionState',
      'aiVisionConfidence',
      'reconnectMqttButton',
      'alertsList',
      'clearAlertsButton',
      'alertPrevDayButton',
      'alertDateInput',
      'alertTodayButton',
      'alertNextDayButton',
    ].forEach((id) => {
      elements[id] = document.getElementById(id);
    });

    elements.mqttStatusChip = document.querySelector('.status-chip--mqtt');
  }

  function hydrateInputs() {

    setInputValue('lightOnThreshold', state.thresholds.lightOn);
    setInputValue('lightOffThreshold', state.thresholds.lightOff);
    setInputValue('soilDryThreshold', state.thresholds.soilDry);
    setInputValue('pumpDurationSeconds', state.thresholds.pumpDuration);
    setInputValue('fanOnThreshold', state.thresholds.fanOn);
    setInputValue('fanOffThreshold', state.thresholds.fanOff);

    setChecked('autoLightToggle', state.controls.autoLight);
    setChecked('autoPumpToggle', state.controls.autoPump);
    setChecked('autoFanToggle', state.controls.autoFan);
    setChecked('doorSyncToggle', state.controls.doorSyncFan);
    setChecked('lightToggle', state.controls.light);
    setChecked('pumpToggle', state.controls.pump);
    setChecked('ricePumpToggle', state.controls.ricePump);
    setChecked('fanToggle', state.controls.fan);
  }

  function bindEvents() {
    elements.modeEspAuto?.addEventListener('click', () => setIotMode(false, { source: 'user' }));
    elements.modeIotManual?.addEventListener('click', () => setIotMode(true, { source: 'user' }));

    Object.keys(DEVICE_META).forEach((device) => {
      const meta = DEVICE_META[device];
      elements[meta.toggleId]?.addEventListener('change', (event) => {
        setDevice(device, event.target.checked, { source: 'user' });
      });
    });

    elements.autoLightToggle?.addEventListener('change', (event) => {
      setAutomationFlag('autoLight', event.target.checked);
    });

    elements.autoPumpToggle?.addEventListener('change', (event) => {
      setAutomationFlag('autoPump', event.target.checked);
      if (!event.target.checked) stopAutoPumpCycle();
    });

    elements.autoFanToggle?.addEventListener('change', (event) => {
      setAutomationFlag('autoFan', event.target.checked);
    });
    elements.doorSyncToggle?.addEventListener('change', (event) => setDoorSync(event.target.checked));
    elements.rainDelayToggle?.addEventListener('change', (event) => { if (!publishChannel('rainDelay', event.target.checked ? '1' : '0')) renderRainDelay(); });
    elements.rainDelayDemo?.addEventListener('click', () => publishChannel('rainDelay', '2'));
    elements.doorOpenButton?.addEventListener('click', () => setDoorManual(90));
    elements.doorCloseButton?.addEventListener('click', () => setDoorManual(0));

    bindThreshold('lightOnThreshold', 'lightOn');
    bindThreshold('lightOffThreshold', 'lightOff');
    bindThreshold('soilDryThreshold', 'soilDry');
    bindThreshold('pumpDurationSeconds', 'pumpDuration');
    bindThreshold('fanOnThreshold', 'fanOn');
    bindThreshold('fanOffThreshold', 'fanOff');


    elements.reconnectMqttButton?.addEventListener('click', reconnectMqtt);
    elements.clearAlertsButton?.addEventListener('click', () => {
      const dateKey = getSelectedAlertDateKey();
      state.alertsByDate[dateKey] = [];
      state.alerts = [];
      saveState();
      renderAlerts();
    });

    elements.alertPrevDayButton?.addEventListener('click', () => {
      setAlertDate(shiftDateKey(getSelectedAlertDateKey(), -1));
    });

    elements.alertNextDayButton?.addEventListener('click', () => {
      setAlertDate(shiftDateKey(getSelectedAlertDateKey(), 1));
    });

    elements.alertTodayButton?.addEventListener('click', () => {
      setAlertDate(getDateKey());
    });

    elements.alertDateInput?.addEventListener('change', () => {
      setAlertDate(elements.alertDateInput.value);
    });

    if(elements.simulateDataButton)elements.simulateDataButton.hidden=true;
  }

  function bindThreshold(inputId, key) {
    const input = elements[inputId];
    if (!input) return;

    input.addEventListener('input', () => {
      gsLastThresholdEdit=Date.now();
      state.thresholds[key] = normalizeThreshold(key, input.value);
      syncThresholdBounds(state.thresholds);
      renderThresholdLabels();
    });

    input.addEventListener('change', () => {
      gsLastThresholdEdit=Date.now();
      state.thresholds[key] = normalizeThreshold(key, input.value);
      syncThresholdBounds(state.thresholds);
      hydrateThresholdInputs();
      saveState();
      publishRuleParameters(key);
      renderSensorCards();
      runFrontendAutomation('threshold');
    });
  }

  function connectMqtt() {
    if (mqttClient || mqttConnected) return;
    if (!state.config.configured || Object.keys(Config.validate(state.config)).length) {
      setMqttStatus('Chưa cấu hình kết nối', 'warning');
      return;
    }

    if (typeof mqtt === 'undefined') {
      setMqttStatus('Thiếu thư viện MQTT', 'error');
      return;
    }

    setMqttStatus('Đang kết nối MQTT', 'connecting');

    const generation = ++mqttGeneration;
    gsReset();
    try {
      mqttClient = mqtt.connect(state.config.url, {
        clientId: `mekongstem_farm_${Math.random().toString(16).slice(2, 10)}`,
        username: state.config.username,
        password: state.config.password,
        clean: true,
        connectTimeout: 6000,
        reconnectPeriod: 2500,
      });
    } catch (error) {
      mqttClient = null;
      setMqttStatus('Lỗi MQTT', 'error');
      addAlert('MQTT', error.message || 'Không thể tạo kết nối MQTT.', 'danger', 'fa-plug-circle-xmark');
      return;
    }

    const client = mqttClient;
    const current = () => generation === mqttGeneration && mqttClient === client;
    client.on('connect', () => {
      if (!current()) return;
      gsReset();
      mqttConnected = true;
      mqttSubscribed = false;
      smartFarmConnected = false;
      smartFarmLastSeenAt = 0;
      subscribeMqttTopics();
    });

    client.on('reconnect', () => {
      if (!current()) return;
      ++subscriptionVersion;
      gsReset();
      invalidateEspModeConfirmation();
      mqttConnected = false;
      mqttSubscribed = false;
      smartFarmConnected = false;
      stopSmartFarmHeartbeat();
      setMqttStatus('Đang kết nối lại', 'connecting');
    });

    client.on('close', () => {
      if (!current()) return;
      ++subscriptionVersion;
      gsReset();
      invalidateEspModeConfirmation();
      mqttConnected = false;
      mqttSubscribed = false;
      smartFarmConnected = false;
      stopSmartFarmHeartbeat();
      if (mqttClient) {
        setMqttStatus('MQTT ngắt kết nối', 'error');
      }
    });

    client.on('error', (error) => {
      if (!current()) return;
      setMqttStatus('Lỗi MQTT', 'error');
      addAlertThrottled('mqtt-error', 'MQTT', error.message || 'Broker trả về lỗi kết nối.', 'danger', 'fa-plug-circle-xmark', 60_000);
    });

    client.on('message', (topic, payload, packet) => {
      if (current() && mqttConnected && !packet?.retain) handleMqttMessage(topic, payload);
    });
  }

  function reconnectMqtt() {
    const stopPending = webPumpOn && pendingMessages.some((item) => item.channel === 'pump' && item.message === state.config.bindings.pump.off);
    disconnectMqtt();
    connectMqtt();
    // A manual retry uses the same routes; retain only an explicit pending stop.
    if (stopPending && mqttClient) publishChannel('pump', state.config.bindings.pump.off);
  }

  function disconnectMqtt() {
    ++mqttGeneration;
    ++subscriptionVersion;
    const client = mqttClient;
    mqttClient = null;
    mqttConnected = false;
    mqttSubscribed = false;
    incomingRoutes.clear();
    pendingMessages = [];
    smartFarmConnected = false;
    smartFarmLastSeenAt = 0;
    smartFarmSyncRequestedAt = 0;
    gsReset();
    stopSmartFarmHeartbeat();
    window.clearTimeout(irrigationAckTimer);
    window.clearTimeout(espActivationTimer);
    irrigationPending = null;
    espActivationState = 'idle';
    espConfirmedManualMode = null;
    espIrrigationConfig = null;
    espClockReady = false;
    irrigationDirty = false;
    irrigationStatus('Chưa nhận cấu hình từ YOLO UNO trên kết nối này.');
    renderEspIrrigationMode();
    client?.end(true);
  }

  function subscribeMqttTopics() {
    if (!mqttClient || !mqttConnected) return;

    incomingRoutes = Config.routes(state.config, true);
    const client = mqttClient;
    const generation = mqttGeneration;
    const subscription = ++subscriptionVersion;
    client.subscribe(Array.from(incomingRoutes.keys()), { qos: 0 }, (error, granted) => {
      if (client !== mqttClient || generation !== mqttGeneration || subscription !== subscriptionVersion || !mqttConnected) return;
      if (error || granted?.some((item) => item.qos === 128)) {
        setMqttStatus('Lỗi nghe topic', 'error');
        addAlert('MQTT', error?.message || 'Broker từ chối subscribe topic.', 'danger', 'fa-triangle-exclamation');
        return;
      }

      mqttSubscribed = true;
      updateMqttDetail();
      setMqttStatus(state.config.features.heartbeat ? 'MQTT OK - chờ Smart Farm' : 'MQTT đã kết nối', state.config.features.heartbeat ? 'warning' : 'online');
      startSmartFarmHeartbeat();
      gsAvailability();
      addAlertThrottled('mqtt-online', 'MQTT', 'Đã sẵn sàng nhận dữ liệu Smart Farm.', 'info', 'fa-wifi', 30_000);
    });
  }

  function handleMqttMessage(topic, payload) {
    const message = payload.toString().trim();
    const channel = incomingRoutes.get(String(topic));
    if(channel === 'presence') {handleSmartFarmPresence(message);return;}
    if(channel === 'board2') {
      // Independent read-only board: never marks the main controller as online.
      if(window.GreenSyncBoard2?.receive(message)?.water === false) addAlertThrottled('board2-water','Bồn nước','Nước trong bồn đã xuống dưới vạch, cần châm thêm.','warning','fa-droplet',30*60_000);
      return;
    }
    // Only the explicit full firmware snapshot is authoritative. Ignore broker
    // loopback, bare legacy values, and unrelated status from older firmware.
    if(channel !== 'irrigationStatus' || !gsBoot || !gsLastProof || Date.now()-gsLastProof >= 15000) return;
    let status;
    try {status=JSON.parse(message);} catch (_) {return;}
    if(status.protocol !== 'GS1' || status.boot !== gsBoot || !status.sensors || !status.outputs || typeof status.manual_mode !== 'boolean' || !Config.validIrrigation(status.config)) return;
    const first = !gsLastSnapshot;
    gsLastSnapshot = Date.now();
    markSmartFarmOnline();
    for(const key of ['temperature','humidity','soilOne','light','lightLux','co2Ppm']) {
      const value=status.sensors[key];
      state.sensors[key]=typeof value==='number'&&Number.isFinite(value)?normalizeSensorValue(key,value):null;
    }
    state.sensors.soilTwo=null;
    state.sensors.updatedAt=Date.now();
    demoDataActive=false;
    gsLightScale=Number.isFinite(status.light_full_scale_lux)?status.light_full_scale_lux:null;
    for(const key of Object.keys(DEVICE_META)) {
      const value=status.outputs[key];
      gsStatusOutputs[key]=typeof value==='boolean'?value:null;
      state.controls[key]=value===true;
      const pending=gsPending.get(key);
      if(pending&&(value===pending.value||Date.now()-pending.t>5000))gsPending.delete(key);
    }
    webPumpOn=state.controls.pump;
    if(!state.controls.pump && autoPumpStarted && !gsPending.has('pump')){autoPumpStarted=false;window.clearTimeout(autoPumpTimer);autoPumpTimer=null;}
    if(status.thresholds && !(document.activeElement?.matches('input[type=range]') && Date.now() - gsLastThresholdEdit < 3000)) {
      for(const key of THRESHOLD_KEYS) if(Number.isFinite(status.thresholds[key]))state.thresholds[key]=normalizeThreshold(key,status.thresholds[key]);
      syncThresholdBounds(state.thresholds);hydrateThresholdInputs();
    }
    state.controls.doorOpen = typeof status.door_open === 'boolean' ? status.door_open : null;
    state.controls.doorSyncFan = status.door_sync_fan === true;
    updateRainDelay(status.rain);
    if(!status.manual_mode){state.controls.autoLight=state.controls.autoPump=state.controls.autoFan=false;}
    handleIrrigationStatus(message);
    updateCameraResult(status.camera);
    window.dispatchEvent(new CustomEvent('greensync:monitor-snapshot',{detail:{...status,historyUsername:state.config.username}}));
    appendHistoryPoint(); evaluateSensorAlerts(); saveState();
    renderSensorCards(); renderControls(); renderMode(); renderAutomation(); renderDoorControls(); drawEnvironmentChart(); gsAvailability();
    if(status.error)addAlertThrottled('gs-device-error-'+status.error,'YOLO UNO',String(status.error),'warning','fa-triangle-exclamation',15000);
    if(first || !status.clock_ready)publishChannel('clock',Math.floor(Date.now()/1000));
    runFrontendAutomation('sensor');
  }

  function publishChannel(channel, payload) {
    if (!state.config.configured || !REGISTRY[channel] || !Config.active(state.config, channel) || !mqttClient || !mqttConnected || !mqttSubscribed) return false;
    if(channel !== 'presence' && !gsReady()) return false;
    const message=channel==='presence'?String(payload):`GS1:${gsBoot}:${String(payload)}`;
    const client=mqttClient, generation=mqttGeneration;
    Config.topics(state.config,channel).forEach(topic=>client.publish(topic,message,{qos:0,retain:false},error=>{
      if(client!==mqttClient||generation!==mqttGeneration)return;
      if(error)addAlert('MQTT',`Không gửi được ${topic}: ${error.message}`,'danger','fa-triangle-exclamation');
    }));
    return true;
  }

  function flushPendingMessages() {
    const messages = pendingMessages.slice();
    pendingMessages = [];
    messages.filter((item) => item.generation === mqttGeneration).forEach((item) => publishChannel(item.channel, item.message));
  }

  function irrigationStatus(text) {
    document.getElementById('irrigationStatus').textContent = text;
  }

  function markIrrigationDirty() {
    irrigationDirty = true;
    irrigationStatus('Có thay đổi chưa lưu xuống YOLO UNO.');
  }

  function renderIrrigation() {
    const config = state.irrigation;
    document.querySelectorAll('[data-irrigation-mode]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.irrigationMode === config.mode));
    });
    document.querySelectorAll('[data-irrigation-day]').forEach((button) => {
      const selected = button.dataset.irrigationDay === 'all' ? config.days.length === 7 : config.days.includes(Number(button.dataset.irrigationDay));
      button.setAttribute('aria-pressed', String(selected));
    });
    const scheduled = config.mode === 'schedule';
    document.getElementById('irrigationScheduleFields').hidden = !scheduled;
    document.getElementById('irrigationMoistureHint').hidden = scheduled;
    const container = document.getElementById('irrigationSlots');
    container.replaceChildren();
    config.slots.forEach((slot, index) => {
      const row = document.createElement('div');
      row.className = 'irrigation-slot';
      const timeLabel = document.createElement('label');
      timeLabel.textContent = `Giờ tưới ${index + 1}`;
      const time = document.createElement('input');
      time.type = 'time';
      time.required = scheduled;
      time.disabled = !scheduled;
      time.value = slot.time;
      time.addEventListener('input', () => { slot.time = time.value; markIrrigationDirty(); });
      timeLabel.append(time);
      const secondsLabel = document.createElement('label');
      secondsLabel.textContent = 'Thời gian (giây)';
      const seconds = document.createElement('input');
      seconds.type = 'number';
      seconds.min = '1';
      seconds.max = '60';
      seconds.step = '1';
      seconds.required = scheduled;
      seconds.disabled = !scheduled;
      seconds.value = slot.seconds;
      seconds.addEventListener('input', () => { slot.seconds = Number(seconds.value); markIrrigationDirty(); });
      secondsLabel.append(seconds);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Xóa';
      remove.setAttribute('aria-label', `Xóa mốc tưới ${index + 1}`);
      remove.addEventListener('click', () => {
        config.slots.splice(index, 1);
        markIrrigationDirty();
        renderIrrigation();
      });
      row.append(timeLabel, secondsLabel, remove);
      container.append(row);
    });
    document.getElementById('addIrrigationSlot').disabled = config.slots.length >= 32;
  }

  function bindIrrigation() {
    renderIrrigation();
    renderEspIrrigationMode();
    document.querySelectorAll('[data-irrigation-mode]').forEach((button) => {
      button.addEventListener('click', () => {
        state.irrigation.mode = button.dataset.irrigationMode;
        markIrrigationDirty();
        renderIrrigation();
      });
    });
    document.querySelectorAll('[data-irrigation-day]').forEach((button) => {
      button.addEventListener('click', () => {
        const day = button.dataset.irrigationDay;
        const days = state.irrigation.days;
        state.irrigation.days = day === 'all' ? [0, 1, 2, 3, 4, 5, 6]
          : days.includes(Number(day)) ? days.filter((item) => item !== Number(day)) : [...days, Number(day)].sort();
        markIrrigationDirty();
        renderIrrigation();
      });
    });
    document.getElementById('addIrrigationSlot').addEventListener('click', () => {
      if (state.irrigation.slots.length >= 32) return;
      state.irrigation.slots.push({ time: '', seconds: state.thresholds.pumpDuration });
      markIrrigationDirty();
      renderIrrigation();
      document.querySelector('.irrigation-slot:last-child input').focus();
    });
    document.getElementById('activateEspIrrigation').addEventListener('click', () => {
      setIotMode(false, { source: 'user' });
    });
    document.getElementById('irrigationForm').addEventListener('submit', (event) => {
      event.preventDefault();
      if (!state.config.features.irrigation || !gsReady()) {irrigationStatus('Chưa xác nhận YOLO UNO; không gửi lịch tưới.');return;}
      const config = state.irrigation;
      const times = config.slots.map((slot) => slot.time);
      if (!config.days.length) { irrigationStatus('Chọn ít nhất một ngày tưới.'); return; }
      if (config.mode === 'schedule' && !config.slots.length) { irrigationStatus('Thêm ít nhất một mốc giờ.'); return; }
      if (times.some((time) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) || new Set(times).size !== times.length) {
        irrigationStatus('Mỗi mốc cần giờ hợp lệ và không trùng nhau.'); return;
      }
      if (config.slots.some((slot) => !Number.isInteger(slot.seconds) || slot.seconds < 1 || slot.seconds > 60)) {
        irrigationStatus('Thời gian mỗi mốc cần từ 1 đến 60 giây (giới hạn thử nghiệm).'); return;
      }
      irrigationPending = JSON.stringify(config);
      saveState();
      irrigationStatus(mqttConnected ? 'Đang gửi, chờ YOLO UNO xác nhận…' : 'Đang chờ kết nối MQTT để gửi cấu hình…');
      publishChannel('irrigation', irrigationPending);
      publishChannel('clock', Math.floor(Date.now() / 1000));
      window.clearTimeout(irrigationAckTimer);
      irrigationAckTimer = window.setTimeout(() => {
        if (irrigationPending) irrigationStatus('Chưa có xác nhận từ YOLO UNO. Kiểm tra kết nối và nạp chương trình YOLO UNO mới, rồi lưu lại.');
      }, 15000);
    });
  }

  function handleIrrigationStatus(message) {
    try {
      const status = JSON.parse(message);
      const config = status.config;
      if (!Config.validIrrigation(config)) return;
      if (typeof status.manual_mode === 'boolean') {
        espConfirmedManualMode = status.manual_mode;
        espIrrigationConfig = config;
        espClockReady = status.clock_ready === true;
        state.controls.iotMode = status.manual_mode;
        saveState();
        renderMode();
        if (!status.manual_mode || espActivationState !== 'pending') {
          window.clearTimeout(espActivationTimer);
          espActivationState = 'idle';
        }
        renderEspIrrigationMode();
      }
      if (status.error) { irrigationStatus(`YOLO UNO chưa lưu được: ${status.error}`); return; }
      const matchesPending = irrigationPending && sameIrrigation(config, JSON.parse(irrigationPending));
      if (irrigationPending && !matchesPending) return;
      if (matchesPending) {
        window.clearTimeout(irrigationAckTimer);
        irrigationPending = null;
        // Preserve any new edits made while waiting for the previous save.
        irrigationDirty = !sameIrrigation(state.irrigation, config);
      }
      if (irrigationDirty) {
        irrigationStatus(matchesPending ? 'YOLO UNO đã lưu cấu hình vừa gửi. Bạn còn thay đổi mới chưa lưu.' : 'Có thay đổi chưa lưu xuống YOLO UNO.');
        return;
      }
      const changed = !sameIrrigation(state.irrigation,config);
      state.irrigation = config;
      saveState();
      if(changed)renderIrrigation();
      const clock = config.mode === 'schedule' && !status.clock_ready ? ' Đang chờ đồng bộ giờ từ Internet hoặc web; lịch chưa chạy.' : '';
      irrigationStatus(`YOLO UNO đã xác nhận cấu hình.${clock} Chạy khi chọn “YOLO UNO tự động”.`);
    } catch (error) {
      // Ignore malformed status messages.
    }
  }

  function sameIrrigation(left, right) {
    const canonical = (config) => JSON.stringify({ mode: config.mode, days: [...config.days].sort(), slots: [...config.slots].sort((a, b) => a.time.localeCompare(b.time)).map((slot) => ({ time: slot.time, seconds: slot.seconds })) });
    return canonical(left) === canonical(right);
  }

  function renderEspIrrigationMode() {
    const button = document.getElementById('activateEspIrrigation');
    const status = document.getElementById('espIrrigationModeStatus');
    if (!state.config.features.irrigation) {
      button.disabled = true;
      button.textContent = 'Bật YOLO UNO tự động';
      button.classList.remove('is-confirmed');
      button.setAttribute('aria-busy', 'false');
      status.dataset.state = 'idle';
      status.textContent = 'Bật hỗ trợ lịch tưới trong cài đặt khi Scratch có xử lý cấu hình, phản hồi và đồng bộ giờ.';
      return;
    }
    const pending = espActivationState === 'pending';
    const active = espConfirmedManualMode === false && !pending;
    button.disabled = !gsReady() || pending || active;
    button.setAttribute('aria-busy', String(pending));
    button.classList.toggle('is-confirmed', active);
    button.textContent = pending ? 'Đang bật…' : active ? '✓ YOLO UNO tự động đã bật' : espActivationState === 'timeout' ? 'Thử bật YOLO UNO tự động' : 'Bật YOLO UNO tự động';
    status.dataset.state = pending ? 'pending' : active ? 'active' : espActivationState;
    if (pending) {
      status.textContent = mqttConnected ? 'Đã gửi yêu cầu bật tự động. Đang chờ YOLO UNO xác nhận…' : 'Đang chờ kết nối MQTT để gửi yêu cầu bật tự động…';
    } else if (active) {
      status.textContent = espIrrigationConfig?.mode === 'schedule'
        ? espClockReady ? 'YOLO UNO đã bật tự động, chờ đến giờ tưới trong lịch đã lưu. Bạn có thể đóng web.' : 'YOLO UNO đã bật tự động. Đang chờ đồng bộ giờ để chạy lịch.'
        : 'YOLO UNO đã bật tự động, tưới khi độ ẩm đất chạm ngưỡng. Bạn có thể đóng web.';
    } else if (espActivationState === 'timeout') {
      status.textContent = 'Chưa nhận được xác nhận từ YOLO UNO. Kiểm tra kết nối, nạp chương trình YOLO UNO mới rồi thử lại.';
    } else {
      status.textContent = espConfirmedManualMode === true ? 'YOLO UNO đang ở chế độ thủ công. Bật YOLO UNO tự động để chạy cách tưới đã lưu.' : 'Chưa có xác nhận chế độ từ YOLO UNO.';
    }
  }

  function invalidateEspModeConfirmation() {
    espConfirmedManualMode = null;
    renderEspIrrigationMode();
  }

  function publishRuleParameters(key) {
    if (REGISTRY[key]?.type !== 'threshold') return;
    publishChannel(key, normalizeThreshold(key, state.thresholds[key]));
  }

  function updateThresholdFromMqtt(key, value) {
    const number = parseNumericValue(value);
    if (!Number.isFinite(number)) return;
    state.thresholds[key] = normalizeThreshold(key, number);
    syncThresholdBounds(state.thresholds);
    hydrateThresholdInputs();
    saveState();
    renderThresholdLabels();
    renderSensorCards();
    runFrontendAutomation('threshold');
  }

  function sendSmartFarmSyncRequest() {
    if (mqttClient && mqttConnected && mqttSubscribed) publishPresenceMessage('GS1:HELLO:'+gsNonce);
  }

  function startSmartFarmHeartbeat() {
    stopSmartFarmHeartbeat();
    sendSmartFarmHeartbeat();
    smartFarmHeartbeatTimer = window.setInterval(sendSmartFarmHeartbeat, SMART_FARM_HEARTBEAT_MS);
  }

  function stopSmartFarmHeartbeat() {
    if (!smartFarmHeartbeatTimer) return;
    window.clearInterval(smartFarmHeartbeatTimer);
    smartFarmHeartbeatTimer = null;
  }

  function sendSmartFarmHeartbeat() {
    if (!mqttClient || !mqttConnected || !mqttSubscribed) return;
    checkSmartFarmTimeout();
    publishPresenceMessage('GS1:HELLO:'+gsNonce);
  }

  function checkMqttConnectionHealth() {
    if (!state.config.configured) return;
    if(!mqttClient){connectMqtt();return;}
    if(!mqttClient.connected){
      cameraResult = Vision.normalize({status:"no_data"}); renderCamera();
      mqttConnected=false; mqttSubscribed=false; smartFarmConnected=false;
      gsAvailability(); setMqttStatus('MQTT ngắt kết nối','error'); return;
    }
    checkSmartFarmTimeout();
    gsAvailability();
  }

  function publishPresenceMessage(payload) {
    if (!mqttClient || !mqttConnected || !mqttSubscribed) return;
    publishChannel('presence', payload);
  }

  function handleSmartFarmPresence(message) {
    const parts=String(message).split(':');
    if(parts.length!==4||parts[0]!=='GS1'||parts[1]!=='READY'||parts[2]!==gsNonce||! /^[0-9a-f]{16}$/.test(parts[3]))return;
    if(gsBoot && gsBoot!==parts[3]) { gsReset(); return; }
    gsBoot=parts[3]; gsLastProof=Date.now();
  }

  function markSmartFarmOnline() {
    const wasConnected=smartFarmConnected;
    smartFarmConnected=true; smartFarmLastSeenAt=Date.now();
    setMqttStatus('YOLO UNO GS1 trực tuyến','online');
    if(!wasConnected)addAlertThrottled('gs-online','GreenSync','Đã nhận trạng thái GS1 từ YOLO UNO.','info','fa-wifi',30000);
  }

  function checkSmartFarmTimeout() {
    if(!gsReady()){
      cameraResult = Vision.normalize({status:"no_data"}); renderCamera();
      if(smartFarmConnected){smartFarmConnected=false;gsReset();}
      setMqttStatus('MQTT OK - chờ YOLO UNO GS1','warning');
      gsAvailability();
    }
  }

  function setMqttStatus(label, tone) {
    if (elements.mqttConnectionStatus) {
      elements.mqttConnectionStatus.textContent = label;
    }

    if (elements.mqttStatusChip) {
      elements.mqttStatusChip.classList.toggle('is-online', tone === 'online');
      elements.mqttStatusChip.classList.toggle('is-warning', tone === 'warning');
      elements.mqttStatusChip.classList.toggle('is-error', tone === 'error');
    }

    updateMqttDetail(label);
  }

  function updateMqttDetail(label = '') {
    if (!elements.mqttDetail) return;
    const base = Config.baseTopic(state.config) || '(topic đầy đủ)';
    const prefix = label ? `${label} - ` : '';
    const farmSeen = smartFarmLastSeenAt ? ` - Nhận dữ liệu lúc ${formatTime(smartFarmLastSeenAt)}` : '';
    elements.mqttDetail.textContent = `${prefix}${state.config.username || 'anonymous'} @ ${base}${farmSeen}`;
  }

  function setIotMode(isIotMode, options = {}) {
    if(!gsReady()){renderMode();return;}
    const next=Boolean(isIotMode);
    state.controls.autoLight=state.controls.autoPump=state.controls.autoFan=false;
    window.clearTimeout(autoPumpTimer);autoPumpTimer=null;autoPumpStarted=false;
    renderAutomation();
    espConfirmedManualMode=null;
    window.clearTimeout(espActivationTimer);
    espActivationState=next?'idle':'pending';
    renderEspIrrigationMode();
    publishChannel('mode',next?'1':'0');
    if(!next)espActivationTimer=window.setTimeout(()=>{if(espActivationState==='pending'){espActivationState='timeout';renderEspIrrigationMode();}},15000);
    renderMode();
  }

  function ensureIotMode(reason) {
    if (state.controls.iotMode) return;
    setIotMode(true, { source: 'auto' });
    addAlert('Chế độ vận hành', `${reason} cần chế độ IoT thủ công.`, 'warning', 'fa-sliders');
  }

  function setDevice(device, isOn, options = {}) {
    const meta=DEVICE_META[device];if(!meta)return;
    if(!gsReady() || !state.controls.iotMode || gsStatusOutputs[device]===null){renderControls();return;}
    const next=Boolean(isOn), previous=gsPending.get(device);
    if(previous && previous.value===next && Date.now()-previous.t<5000){renderControls();return;}
    if(publishChannel(device,next?'1':'0')) gsPending.set(device,{value:next,t:Date.now()});
    renderControls();
  }

  function setDoorSync(enabled) {
    if(!gsReady()) { renderDoorControls(); return; }
    if(publishChannel('doorSync',enabled?'1':'0')) addAlertThrottled('door-sync-'+enabled,'Cửa nhà kính',enabled?'Đã bật đồng bộ cửa với quạt.':'Đã tắt đồng bộ cửa; có thể điều khiển thủ công.','info','fa-door-open',5000);
    else renderDoorControls();
  }

  function updateRainDelay(rain) {
    const wasHolding = gsRain?.hold === true;
    gsRain = rain && typeof rain.enabled === 'boolean' ? rain : null;
    if (gsRain?.hold && !wasHolding) addAlertThrottled('rain-hold', 'Hoãn tưới', rainReason(), 'info', 'fa-cloud-rain', 600_000);
    renderRainDelay();
  }

  function rainReason() {
    return gsRain.demo ? 'Đang hoãn tưới vì mưa giả lập (chế độ thử).'
      : `Đang hoãn tưới vì sắp mưa: ${gsRain.prob}%, khoảng ${gsRain.mm} mm trong 6 giờ tới.`;
  }

  function renderRainDelay() {
    const ready = gsReady() && gsRain !== null;
    setChecked('rainDelayToggle', gsRain?.enabled === true);
    if (elements.rainDelayToggle) elements.rainDelayToggle.disabled = !ready;
    if (elements.rainDelayDemo) elements.rainDelayDemo.disabled = !ready || !gsRain.enabled || gsRain.demo === true;
    let text = 'Chưa nhận trạng thái hoãn tưới từ YOLO UNO.';
    if (gsReady() && !gsRain) text = 'Chương trình trên YOLO UNO chưa có chức năng này. Cần nạp bản mới.';
    else if (ready) {
      if (!gsRain.enabled) text = 'Đang tắt. YOLO UNO tưới theo độ ẩm hoặc lịch, không xét dự báo.';
      else if (gsRain.hold) text = `${rainReason()} Hoãn thêm tối đa ${gsRain.left_min} phút.`;
      else if (gsRain.demo) text = 'Mưa giả lập đang bật. YOLO UNO sẽ hoãn khi đến lúc cần tưới ở chế độ tự động.';
      else if (typeof gsRain.prob !== 'number') text = 'Chưa có dự báo. YOLO UNO vẫn tưới bình thường.';
      else text = `Không hoãn. Dự báo 6 giờ tới: ${gsRain.prob}%, khoảng ${gsRain.mm} mm.`;
    }
    setText('rainDelayStatus', text);
  }

  function setDoorManual(angle) {
    if(!gsReady()) { renderDoorControls(); return; }
    if(publishChannel('door',String(angle))) addAlertThrottled('door-manual-'+angle,'Cửa nhà kính',angle===90?'Đã gửi lệnh mở cửa.':'Đã gửi lệnh đóng cửa.','info','fa-door-open',5000);
  }

  function renderDoorControls() {
    setChecked('doorSyncToggle',state.controls.doorSyncFan===true);
    if(elements.doorSyncToggle)elements.doorSyncToggle.disabled=!gsReady();
    if(elements.doorOpenButton)elements.doorOpenButton.disabled=!gsReady();
    if(elements.doorCloseButton)elements.doorCloseButton.disabled=!gsReady();
    const status=state.controls.doorOpen===true?'Đang mở':state.controls.doorOpen===false?'Đang đóng':'Chưa nhận trạng thái';
    setText('doorStatus',`${status} · ${state.controls.doorSyncFan?'Đồng bộ với quạt':'Điều khiển thủ công'}`);
  }

  function setAutomationFlag(key, isEnabled) {
    if(!gsReady() || !state.controls.iotMode){renderAutomation();return;}
    state.controls[key] = Boolean(isEnabled);
    if (isEnabled) ensureIotMode('Tự động hóa web');
    saveState();
    renderAutomation();
    addAlert('Tự động hóa', `${automationLabel(key)}: ${isEnabled ? 'bật' : 'tắt'}.`, 'info', 'fa-gears');
    runFrontendAutomation('toggle');
  }

  function runFrontendAutomation(source) {
    if (!gsReady() || !state.controls.iotMode || demoDataActive) return;

    const sensors = state.sensors;
    const thresholds = state.thresholds;
    const soilAverage = getSoilAverage();

    if (state.controls.autoLight && Number.isFinite(sensors.light)) {
      if (sensors.light <= thresholds.lightOn && !state.controls.light) {
        setDevice('light', true, { source: 'auto' });
      } else if (sensors.light >= thresholds.lightOff && state.controls.light) {
        setDevice('light', false, { source: 'auto' });
      }
    }

    if (state.controls.autoFan && Number.isFinite(sensors.temperature)) {
      if (sensors.temperature >= thresholds.fanOn && !state.controls.fan) {
        setDevice('fan', true, { source: 'auto' });
      } else if (sensors.temperature <= thresholds.fanOff && state.controls.fan) {
        setDevice('fan', false, { source: 'auto' });
      }
    }

    if (state.controls.autoPump && Number.isFinite(soilAverage)) {
      const now = Date.now();
      if (soilAverage <= thresholds.soilDry && !state.controls.pump && now - lastPumpCycleAt >= PUMP_COOLDOWN_MS) {
        autoPumpStarted = true;
        lastPumpCycleAt = now;
        setDevice('pump', true, { source: 'auto' });

        if (autoPumpTimer) window.clearTimeout(autoPumpTimer);
        autoPumpTimer = window.setTimeout(() => {
          if (autoPumpStarted) {
            setDevice('pump', false, { source: 'auto' });
            autoPumpStarted = false;
          }
          autoPumpTimer = null;
        }, clamp(thresholds.pumpDuration, 1, 60) * 1000);
      }

      if (source !== 'timer' && autoPumpStarted && soilAverage >= thresholds.soilDry + 12) {
        stopAutoPumpCycle();
      }
    }
  }

  function stopAutoPumpCycle() {
    if (autoPumpTimer) {
      window.clearTimeout(autoPumpTimer);
      autoPumpTimer = null;
    }

    if (autoPumpStarted && state.controls.pump) {
      setDevice('pump', false, { source: 'auto' });
    }

    autoPumpStarted = false;
  }

  function updateSensor(name, value, options = {}) {
    if (!Number.isFinite(value)) return;

    if (options.source === 'mqtt') demoDataActive = false;
    state.sensors[name] = normalizeSensorValue(name, value);
    state.sensors.updatedAt = Date.now();
    appendHistoryPoint();
    evaluateSensorAlerts();
    saveState();
    renderSensorCards();
    drawEnvironmentChart();

    if (options.source === 'mqtt') {
      updateMqttDetail('Đã nhận dữ liệu');
    }

    runFrontendAutomation('sensor');
  }

  function evaluateSensorAlerts() {
    const sensors = state.sensors;
    const thresholds = state.thresholds;
    const soilAverage = getSoilAverage();

    if (Number.isFinite(sensors.temperature) && sensors.temperature >= thresholds.fanOn) {
      addAlertThrottled('temp-high', 'Nhiệt độ cao', `Đang ở ${formatNumber(sensors.temperature, 1)}°C; quạt tự động xử lý theo ngưỡng.`, 'info', 'fa-temperature-high');
    }

    if (Number.isFinite(sensors.light) && sensors.light <= thresholds.lightOn) {
      addAlertThrottled('light-low', 'Ánh sáng thấp', `Cường độ còn ${formatNumber(sensors.light, 0)}%; đèn tự động xử lý theo ngưỡng.`, 'info', 'fa-sun');
    }

    if (Number.isFinite(soilAverage) && soilAverage <= thresholds.soilDry) {
      addAlertThrottled('soil-dry', 'Đất khô', `Độ ẩm đất trung bình ${formatNumber(soilAverage, 0)}%; hệ thống tưới xử lý theo ngưỡng.`, 'info', 'fa-seedling');
    }
  }

  function appendHistoryPoint() {
    const point = {
      t: Date.now(),
      temperature: state.sensors.temperature,
      humidity: state.sensors.humidity,
      light: state.sensors.light,
      soilAverage: getSoilAverage(),
    };

    const latest = state.history[state.history.length - 1];
    if (latest && point.t - latest.t < 8000) {
      Object.assign(latest, point);
    } else {
      state.history.push(point);
      state.history = state.history.slice(-HISTORY_LIMIT);
    }
  }

  function renderAll() {
    renderSensorCards();
    renderControls();
    renderMode();
    renderAutomation();
    renderDoorControls();
    renderThresholdLabels();
    renderCamera();
    renderAlertDateControls();
    renderAlerts();
    drawEnvironmentChart();
    updateMqttDetail();
  }

  function renderSensorCards() {
    const sensors = state.sensors;
    const soilAverage = getSoilAverage();

    renderMetric({
      key: 'temperature',
      valueElement: 'temperatureValue',
      gaugeElement: 'temperatureGauge',
      statusElement: 'temperatureStatus',
      value: sensors.temperature,
      unit: '°C',
      decimals: 1,
      gauge: Number.isFinite(sensors.temperature) ? clamp(((sensors.temperature - 10) / 35) * 100, 0, 100) : 0,
      status: getTemperatureStatus(sensors.temperature),
    });

    renderMetric({
      key: 'humidity',
      valueElement: 'humidityValue',
      gaugeElement: 'humidityGauge',
      statusElement: 'humidityStatus',
      value: sensors.humidity,
      unit: '%',
      decimals: 0,
      gauge: sensors.humidity,
      status: getHumidityStatus(sensors.humidity),
    });

    renderMetric({
      key: 'light',
      valueElement: 'lightValue',
      gaugeElement: 'lightGauge',
      statusElement: 'lightStatus',
      value: sensors.light,
      unit: '%',
      decimals: 0,
      gauge: sensors.light,
      status: getLightStatus(sensors.light),
    });

    renderMetric({
      key: 'soil',
      valueElement: 'soilAverageValue',
      gaugeElement: 'soilGauge',
      statusElement: 'soilStatus',
      value: soilAverage,
      unit: '%',
      decimals: 0,
      gauge: soilAverage,
      status: getSoilStatus(soilAverage),
    });

    setText('soilConditionValue', Number.isFinite(soilAverage)
      ? `${formatNumber(soilAverage, 0)}% · ${getSoilStatus(soilAverage).label}` : 'Chưa có dữ liệu');
    setText('soilOneValue', Number.isFinite(sensors.soilOne) ? `${formatNumber(sensors.soilOne, 0)}%` : '--%');
    setText('soilTwoValue', 'Không lắp');
    setText('co2PpmValue', Number.isFinite(sensors.co2Ppm)?`${formatNumber(sensors.co2Ppm,0)} ppm`:'-- ppm');
    setText('co2PpmStatus', Number.isFinite(sensors.co2Ppm)?'ACD1100 · dữ liệu đo':'Chưa có dữ liệu ACD1100');
    setText('lightLuxValue', Number.isFinite(sensors.lightLux)?`${formatNumber(sensors.lightLux,1)} lux`:'-- lux');
    setText('lightLuxStatus', gsLightScale?`Chỉ số % quy đổi: ${gsLightScale} lux = 100% (tham chiếu)`:'VEML6040: chờ dữ liệu');
    setText('lastUpdatedValue', sensors.updatedAt ? formatRelativeTime(sensors.updatedAt) : '--');
    setText('cropConditionValue', getCropCondition());
  }

  function renderMetric(config) {
    const valueElement = elements[config.valueElement];
    const gaugeElement = elements[config.gaugeElement];
    const statusElement = elements[config.statusElement];
    const card = document.querySelector(`[data-metric="${config.key}"]`);

    if (valueElement) {
      valueElement.innerHTML = Number.isFinite(config.value)
        ? `${formatNumber(config.value, config.decimals)}<span>${config.unit}</span>`
        : `--<span>${config.unit}</span>`;
    }

    if (gaugeElement) {
      gaugeElement.style.width = `${clamp(config.gauge || 0, 0, 100)}%`;
    }

    if (statusElement) {
      statusElement.textContent = config.status.label;
    }

    if (card) {
      card.classList.remove('is-good', 'is-watch', 'is-alert');
      card.classList.add(`is-${config.status.tone}`);
    }
  }

  function renderMode() {
    elements.modeEspAuto?.classList.toggle('is-active', !state.controls.iotMode);
    elements.modeIotManual?.classList.toggle('is-active', state.controls.iotMode);
  }

  function renderControls() {
    Object.entries(DEVICE_META).forEach(([device, meta]) => {
      const isOn = Boolean(state.controls[device]);
      const toggle = elements[meta.toggleId];
      const status = elements[meta.statusId];
      const row = document.querySelector(meta.rowSelector);

      if (toggle && toggle.checked !== isOn) toggle.checked = isOn;
      const pending = gsPending.get(device);
      if (status) status.textContent = !gsReady()||gsStatusOutputs[device]===null ? 'Chưa xác nhận' : pending&&Date.now()-pending.t<5000?'Chờ phản hồi…':isOn?'Bật':'Tắt';
      if(toggle)toggle.disabled=!gsReady()||!state.controls.iotMode||gsStatusOutputs[device]===null;
      row?.classList.toggle('is-on', isOn);
    });
    renderDoorControls();
  }

  function renderAutomation() {
    setChecked('autoLightToggle', state.controls.autoLight);
    setChecked('autoPumpToggle', state.controls.autoPump);
    setChecked('autoFanToggle', state.controls.autoFan);
  }

  function renderThresholdLabels() {
    setText('lightOnThresholdValue', `${state.thresholds.lightOn}%`);
    setText('lightOffThresholdValue', `${state.thresholds.lightOff}%`);
    setText('soilDryThresholdValue', `${state.thresholds.soilDry}%`);
    setText('fanOnThresholdValue', `${state.thresholds.fanOn}°C`);
    setText('fanOffThresholdValue', `${state.thresholds.fanOff}°C`);
  }

  function updateCameraResult(raw) {
    // Legacy UART carries one fixed label; dynamic AI results and alerts come only from the configured model.
    cameraResult = Vision.normalize(raw);
    renderCamera();
  }

  function renderCamera() {
    const url = Vision.streamUrl(state.cameraUrl) || '';
    for (const id of ['cameraOpenStream','cameraOpenPage']) {
      const link = document.getElementById(id);
      if (!link) continue;
      if (url) { link.href = id==='cameraOpenStream'?url:new URL(url).origin+'/'; link.removeAttribute('aria-disabled'); link.tabIndex=0; }
      else { link.removeAttribute('href'); link.setAttribute('aria-disabled','true'); link.tabIndex=-1; }
    }
    setText('cameraStatus', url?'Đã đặt IP':'Chưa đặt IP');
    setText('cameraIpText',url || 'Nhập IP camera để mở video trực tiếp.');
    if (window.GreenSyncMonitor?.renderVision()) return;
    setText('aiVisionState','');
    setText('aiVisionConfidence','');
    const panel=document.getElementById('aiVisionPanel');if(panel)panel.dataset.status='no_data';
  }

  function renderAlertDateControls() {
    const dateKey = getSelectedAlertDateKey();
    const todayKey = getDateKey();
    const dayAlerts = getAlertsForDate(dateKey);

    setInputValue('alertDateInput', dateKey);
    if (elements.alertDateInput) {
      elements.alertDateInput.max = todayKey;
    }

    if (elements.alertTodayButton) {
      elements.alertTodayButton.disabled = dateKey === todayKey;
      elements.alertTodayButton.title = `${dayAlerts.length} sự kiện trong ngày đang xem`;
    }

    if (elements.alertNextDayButton) {
      elements.alertNextDayButton.disabled = dateKey >= todayKey;
    }
  }

  function renderAlerts() {
    if (!elements.alertsList) return;

    state.alerts = getAlertsForDate(getSelectedAlertDateKey());
    renderAlertDateControls();

    if (!state.alerts.length) {
      elements.alertsList.innerHTML = '<div class="alert-empty">Không có cảnh báo trong ngày này</div>';
      return;
    }

    elements.alertsList.innerHTML = state.alerts.map((alert) => {
      const alertDateKey = getDateKey(new Date(normalizeTimestamp(alert.t)));
      const ageText = alertDateKey === getDateKey() ? ` · ${formatRelativeTime(alert.t)}` : '';

      return `
        <article class="alert-item" data-level="${escapeHtml(alert.level)}">
          <div class="alert-item__icon"><i class="fa-solid ${escapeHtml(alert.icon)}"></i></div>
          <div>
            <h3>${escapeHtml(alert.title)}</h3>
            <p>${escapeHtml(formatAlertTimestamp(alert.t))} · ${escapeHtml(alert.message)}${escapeHtml(ageText)}</p>
          </div>
        </article>
      `;
    }).join('');
  }

  function drawEnvironmentChart() {
    const canvas = elements.environmentChart;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, Math.floor(rect.width || canvas.clientWidth || 640));
    const height = Math.max(210, Math.floor(rect.height || 210));
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const padding = { top: 20, right: 18, bottom: 30, left: 36 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;

    ctx.fillStyle = '#fbfdfc';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.font = '11px Inter, sans-serif';
    ctx.fillStyle = '#64748b';

    for (let i = 0; i <= 4; i += 1) {
      const y = padding.top + (chartHeight / 4) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();
      ctx.fillText(`${100 - i * 25}`, 8, y + 4);
    }

    const points = state.history.filter((point) => point && Number.isFinite(point.t)).slice(-HISTORY_LIMIT);
    if (!points.length) {
      ctx.fillStyle = '#64748b';
      ctx.font = '700 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Chưa có dữ liệu biểu đồ', width / 2, height / 2);
      ctx.textAlign = 'left';
      return;
    }

    const xForIndex = (index) => {
      if (points.length === 1) return padding.left + chartWidth / 2;
      return padding.left + (chartWidth / (points.length - 1)) * index;
    };

    const yForValue = (value) => padding.top + chartHeight - (clamp(value, 0, 100) / 100) * chartHeight;

    CHART_SERIES.forEach((series) => {
      ctx.strokeStyle = series.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      let hasStarted = false;

      points.forEach((point, index) => {
        const raw = point[series.key];
        if (!Number.isFinite(raw)) return;

        const x = xForIndex(index);
        const y = yForValue(series.normalize(raw));
        if (!hasStarted) {
          ctx.moveTo(x, y);
          hasStarted = true;
        } else {
          ctx.lineTo(x, y);
        }
      });

      if (hasStarted) ctx.stroke();
    });

    const first = new Date(points[0].t);
    const last = new Date(points[points.length - 1].t);
    ctx.fillStyle = '#64748b';
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(formatTime(first), padding.left, height - 10);
    ctx.textAlign = 'right';
    ctx.fillText(formatTime(last), width - padding.right, height - 10);
    ctx.textAlign = 'left';
  }

  function addAlert(title, message, level = 'info', icon = 'fa-circle-info') {
    const alert = {
      title,
      message,
      level,
      icon,
      t: Date.now(),
    };
    const dateKey = getDateKey(new Date(alert.t));
    const dayAlerts = [alert, ...getAlertsForDate(dateKey)].slice(0, ALERT_LIMIT);

    state.alertsByDate[dateKey] = dayAlerts;
    if (getSelectedAlertDateKey() === dateKey) {
      state.alerts = dayAlerts;
    }

    saveState();
    renderAlerts();
    window.dispatchEvent(new CustomEvent('agrinova:alert', { detail: { ...alert, id: `local-${alert.t}-${Math.random().toString(16).slice(2)}` } }));
  }

  function addAlertThrottled(key, title, message, level = 'info', icon = 'fa-circle-info', cooldown = SENSOR_ALERT_COOLDOWN_MS) {
    const now = Date.now();
    const last = alertThrottle.get(key) || 0;
    if (now - last < cooldown) return;
    alertThrottle.set(key, now);
    addAlert(title, message, level, icon);
  }

  function simulateSensorData() {
    if (mqttConnected || mqttClient) {
      notifySettings('Không tạo dữ liệu demo khi website đang kết nối MQTT. Ngắt kết nối thiết bị thật trước khi thử.', true);
      return;
    }
    demoDataActive = true;
    const previous = state.sensors;
    const next = {
      temperature: randomAround(Number.isFinite(previous.temperature) ? previous.temperature : 28, 2.8, 18, 38),
      humidity: randomAround(Number.isFinite(previous.humidity) ? previous.humidity : 68, 8, 35, 95),
      light: randomAround(Number.isFinite(previous.light) ? previous.light : 56, 18, 5, 100),
      soilOne: randomAround(Number.isFinite(previous.soilOne) ? previous.soilOne : 58, 11, 15, 96),
      soilTwo: randomAround(Number.isFinite(previous.soilTwo) ? previous.soilTwo : 61, 11, 15, 96),
    };

    updateSensor('temperature', next.temperature);
    updateSensor('humidity', next.humidity);
    updateSensor('light', next.light);
    updateSensor('soilOne', next.soilOne);
    updateSensor('soilTwo', next.soilTwo);
  }

  function loadState() {
    let stored = null;
    try {
      const current = window.localStorage.getItem(STORAGE_KEY);
      if (current) {
        stored = JSON.parse(current);
      } else {
        const legacy = JSON.parse(window.localStorage.getItem(LEGACY_STORAGE_KEY) || 'null');
        if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
          stored = { ...legacy, config: Config.migrate(legacy) };
          // Keep the legacy entry intact; the first successful save persists v2.
        }
      }
    } catch (error) {
      stored = null;
      storageError = true;
    }

    const next = deepMerge(DEFAULT_STATE, stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {});
    for (const key of ['thresholds', 'controls', 'ui', 'irrigation']) {
      if (!next[key] || typeof next[key] !== 'object' || Array.isArray(next[key])) next[key] = Config.clone(DEFAULT_STATE[key]);
    }
    if (!['moisture', 'schedule'].includes(next.irrigation.mode)
      || !Array.isArray(next.irrigation.days) || !Array.isArray(next.irrigation.slots)
      || next.irrigation.slots.some((slot) => !slot || typeof slot.time !== 'string' || !Number.isInteger(slot.seconds))) {
      next.irrigation = Config.clone(DEFAULT_STATE.irrigation);
    }
    next.config = Config.normalize(next.config);
    if (Object.keys(Config.validate(next.config)).length) next.config.configured = false;
    next.history = Array.isArray(next.history)
      ? next.history.filter((item) => item && Number.isFinite(item.t)).slice(-HISTORY_LIMIT)
      : [];
    const legacyAlerts = normalizeAlertItems(next.alerts);
    next.alertsByDate = normalizeAlertsByDate(next.alertsByDate);
    mergeAlertsIntoDateMap(next.alertsByDate, legacyAlerts);

    next.ui = next.ui && typeof next.ui === 'object' ? next.ui : {};
    next.ui.alertDate = getDateKey();
    next.alerts = getAlertsForDateFromMap(next.alertsByDate, next.ui.alertDate);

    Object.keys(next.thresholds).forEach((key) => {
      next.thresholds[key] = normalizeThreshold(key, next.thresholds[key]);
    });
    syncThresholdBounds(next.thresholds);

    // Persisted readings and switch positions are not live board state.
    next.sensors = Config.clone(DEFAULT_STATE.sensors);
    next.controls.light = next.controls.pump = next.controls.fan = next.controls.ricePump = false;
    next.controls.iotMode = false;
    next.cameraUrl = Vision.streamUrl(next.cameraUrl) || '';
    next.controls.autoLight=next.controls.autoPump=next.controls.autoFan=false;

    return next;
  }

  function saveState() {
    return persistState(state);
  }

  function persistState(candidate) {
    try {
      const compactState = {
        ...candidate,
        history: candidate.history.slice(-HISTORY_LIMIT),
        alerts: candidate.alerts.slice(0, ALERT_LIMIT),
        alertsByDate: compactAlertsByDate(candidate.alertsByDate),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compactState));
      return true;
    } catch (error) {
      notifySettings('Không lưu được trên trình duyệt. Kiểm tra quyền lưu trữ hoặc dung lượng bộ nhớ.', true);
      return false;
    }
  }

  function setAlertDate(dateKey) {
    state.ui = state.ui && typeof state.ui === 'object' ? state.ui : {};
    const todayKey = getDateKey();
    const normalized = normalizeDateKey(dateKey) || todayKey;
    state.ui.alertDate = normalized > todayKey ? todayKey : normalized;
    state.alerts = getAlertsForDate(state.ui.alertDate);
    saveState();
    renderAlerts();
  }

  function getSelectedAlertDateKey() {
    state.ui = state.ui && typeof state.ui === 'object' ? state.ui : {};
    if (!normalizeDateKey(state.ui.alertDate)) {
      state.ui.alertDate = getDateKey();
    }
    return state.ui.alertDate;
  }

  function getAlertsForDate(dateKey) {
    return getAlertsForDateFromMap(state.alertsByDate, dateKey);
  }

  function getAlertsForDateFromMap(alertsByDate, dateKey) {
    const key = normalizeDateKey(dateKey) || getDateKey();
    const source = alertsByDate && typeof alertsByDate === 'object' ? alertsByDate[key] : [];
    return normalizeAlertItems(source).slice(0, ALERT_LIMIT);
  }

  function normalizeAlertItems(alerts) {
    if (!Array.isArray(alerts)) return [];

    return alerts
      .filter((alert) => alert && alert.title)
      .map((alert) => ({
        title: String(alert.title || 'Cảnh báo'),
        message: String(alert.message || ''),
        level: String(alert.level || 'info'),
        icon: String(alert.icon || 'fa-circle-info'),
        t: normalizeTimestamp(alert.t),
      }))
      .sort((a, b) => b.t - a.t)
      .slice(0, ALERT_LIMIT);
  }

  function normalizeAlertsByDate(alertsByDate) {
    const output = {};
    if (!alertsByDate || typeof alertsByDate !== 'object' || Array.isArray(alertsByDate)) return output;

    Object.entries(alertsByDate).forEach(([dateKey, alerts]) => {
      const key = normalizeDateKey(dateKey);
      if (!key) return;
      output[key] = normalizeAlertItems(alerts).slice(0, ALERT_LIMIT);
    });

    return output;
  }

  function mergeAlertsIntoDateMap(alertsByDate, alerts) {
    normalizeAlertItems(alerts).forEach((alert) => {
      const dateKey = getDateKey(new Date(alert.t));
      const current = Array.isArray(alertsByDate[dateKey]) ? alertsByDate[dateKey] : [];
      const exists = current.some((item) => (
        item.t === alert.t
        && item.title === alert.title
        && item.message === alert.message
      ));
      if (exists) return;
      alertsByDate[dateKey] = normalizeAlertItems([alert, ...current]).slice(0, ALERT_LIMIT);
    });
  }

  function compactAlertsByDate(alertsByDate) {
    return normalizeAlertsByDate(alertsByDate);
  }

  function normalizeTimestamp(value) {
    if (Number.isFinite(value)) return value;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : Date.now();
  }

  function deepMerge(base, patch) {
    const output = Config.clone(base);
    if (!patch || typeof patch !== 'object') return output;

    Object.entries(patch).forEach(([key, value]) => {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) return;
      if (Array.isArray(value)) {
        output[key] = value.slice();
      } else if (value && typeof value === 'object' && base[key] && typeof base[key] === 'object' && !Array.isArray(base[key])) {
        output[key] = deepMerge(base[key], value);
      } else {
        output[key] = value;
      }
    });

    return output;
  }

  function parseNumericValue(value) {
    return Config.parseNumber(value);
  }

  function parseBinary(value) {
    const normalized = String(value ?? '').trim().toUpperCase();
    if (['1', 'ON', 'TRUE', 'YES', 'BẬT', 'BAT'].includes(normalized)) return true;
    if (['0', 'OFF', 'FALSE', 'NO', 'TẮT', 'TAT'].includes(normalized)) return false;
    return null;
  }

  function normalizeSensorValue(name, value) {
    if (name === 'humidity' || name === 'light' || name === 'soilOne' || name === 'soilTwo') {
      return clamp(value, 0, 100);
    }

    if (name === 'temperature') {
      return clamp(value, -20, 80);
    }

    return value;
  }

  function normalizeThreshold(key, value) {
    const number = Number.parseFloat(value);
    const fallback = DEFAULT_STATE.thresholds[key];
    const next = Number.isFinite(number) ? number : fallback;

    if (key === 'pumpDuration') return Math.round(clamp(next, 1, 60));
    if (key === 'fanOn') return Math.round(clamp(next, 15, 45));
    if (key === 'fanOff') return Math.round(clamp(next, 10, 40));
    return Math.round(clamp(next, 0, 100));
  }

  function syncThresholdBounds(thresholds) {
    if (thresholds.lightOff <= thresholds.lightOn) {
      thresholds.lightOff = Math.min(100, thresholds.lightOn + 5);
      if (thresholds.lightOff === thresholds.lightOn) {
        thresholds.lightOn = Math.max(0, thresholds.lightOff - 5);
      }
    }

    if (thresholds.fanOff >= thresholds.fanOn) {
      thresholds.fanOff = Math.max(10, thresholds.fanOn - 1);
      if (thresholds.fanOff === thresholds.fanOn) {
        thresholds.fanOn = Math.min(45, thresholds.fanOff + 1);
      }
    }
  }

  function hydrateThresholdInputs() {
    setInputValue('lightOnThreshold', state.thresholds.lightOn);
    setInputValue('lightOffThreshold', state.thresholds.lightOff);
    setInputValue('soilDryThreshold', state.thresholds.soilDry);
    setInputValue('pumpDurationSeconds', state.thresholds.pumpDuration);
    setInputValue('fanOnThreshold', state.thresholds.fanOn);
    setInputValue('fanOffThreshold', state.thresholds.fanOff);
    renderThresholdLabels();
  }

  function normalizeNullableNumber(value) {
    const number = Number.parseFloat(value);
    return Number.isFinite(number) ? number : null;
  }

  function getSoilAverage() {
    const values = [state.sensors.soilOne].filter(Number.isFinite);
    if (!values.length) return NaN;
    return values.reduce((total, value) => total + value, 0) / values.length;
  }

  function getTemperatureStatus(value) {
    if (!Number.isFinite(value)) return { label: 'Chưa có dữ liệu', tone: 'watch' };
    if (value >= state.thresholds.fanOn) return { label: 'Nhiệt độ cao', tone: 'alert' };
    if (value <= state.thresholds.fanOff) return { label: 'Đang mát', tone: 'watch' };
    return { label: 'Ổn định', tone: 'good' };
  }

  function getHumidityStatus(value) {
    if (!Number.isFinite(value)) return { label: 'Chưa có dữ liệu', tone: 'watch' };
    if (value < 45) return { label: 'Không khí khô', tone: 'watch' };
    if (value > 85) return { label: 'Độ ẩm cao', tone: 'watch' };
    return { label: 'Phù hợp', tone: 'good' };
  }

  function getLightStatus(value) {
    if (!Number.isFinite(value)) return { label: 'Chưa có dữ liệu', tone: 'watch' };
    if (value <= state.thresholds.lightOn) return { label: 'Thiếu sáng', tone: 'alert' };
    if (value >= state.thresholds.lightOff) return { label: 'Ánh sáng mạnh', tone: 'good' };
    return { label: 'Trung bình', tone: 'good' };
  }

  function getSoilStatus(value) {
    if (!Number.isFinite(value)) return { label: 'Chưa có dữ liệu', tone: 'watch' };
    if (value <= state.thresholds.soilDry) return { label: 'Đất khô', tone: 'alert' };
    if (value >= 82) return { label: 'Đất ẩm nhiều', tone: 'watch' };
    return { label: 'Đủ ẩm', tone: 'good' };
  }

  function getCropCondition() {
    const temp = getTemperatureStatus(state.sensors.temperature);
    const light = getLightStatus(state.sensors.light);
    const soil = getSoilStatus(getSoilAverage());

    if (soil.tone === 'alert') return 'Cần tưới nước';
    if (light.tone === 'alert') return 'Cần bổ sung ánh sáng';
    if (temp.tone === 'alert') return 'Cần làm mát';
    if (temp.label === 'Chưa có dữ liệu' && light.label === 'Chưa có dữ liệu' && soil.label === 'Chưa có dữ liệu') {
      return 'Đang chờ dữ liệu';
    }
    return 'Ổn định';
  }

  function getDeviceActionTitle(device, isOn) {
    const action = isOn ? 'Bật' : 'Tắt';
    const names = {
      light: 'đèn trồng cây',
      pump: 'máy bơm',
      ricePump: 'máy bơm thuốc',
      fan: 'quạt điều hòa',
    };
    return `${action} ${names[device] || 'thiết bị'}`;
  }

  function getDeviceSourceLabel(source) {
    if (source === 'auto') return 'tự động hóa web';
    if (source === 'mqtt') return 'YOLO UNO/MQTT';
    return 'IoT';
  }

  function automationLabel(key) {
    return {
      autoLight: 'Đèn theo ánh sáng',
      autoPump: 'Tưới theo độ ẩm đất',
      autoFan: 'Quạt theo nhiệt độ',
    }[key] || key;
  }

  function randomAround(center, spread, min, max) {
    return clamp(center + (Math.random() - 0.5) * spread * 2, min, max);
  }

  function clamp(value, min, max) {
    const number = Number.parseFloat(value);
    if (!Number.isFinite(number)) return min;
    return Math.min(max, Math.max(min, number));
  }

  function formatNumber(value, decimals = 0) {
    if (!Number.isFinite(value)) return '--';
    return new Intl.NumberFormat('vi-VN', {
      maximumFractionDigits: decimals,
      minimumFractionDigits: decimals,
    }).format(value);
  }

  function formatTime(date) {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  }

  function formatAlertTimestamp(timestamp) {
    const date = new Date(normalizeTimestamp(timestamp));
    const prefix = getDateKey(date) === getDateKey()
      ? 'Hôm nay'
      : formatDateLabel(date);
    return `${prefix} lúc ${formatTime(date)}`;
  }

  function formatDateLabel(date) {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(date);
  }

  function getDateKey(dateInput = new Date()) {
    const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
    if (!Number.isFinite(date.getTime())) return getDateKey(new Date());

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function normalizeDateKey(value) {
    const text = String(value || '').trim();
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      const date = parseDateKey(text);
      return Number.isFinite(date.getTime()) && getDateKey(date) === text ? text : '';
    }

    const parsed = new Date(text);
    return Number.isFinite(parsed.getTime()) ? getDateKey(parsed) : '';
  }

  function parseDateKey(dateKey) {
    const [year, month, day] = String(dateKey || '').split('-').map((part) => Number.parseInt(part, 10));
    if (!year || !month || !day) return new Date(Number.NaN);
    return new Date(year, month - 1, day);
  }

  function shiftDateKey(dateKey, days) {
    const date = parseDateKey(normalizeDateKey(dateKey) || getDateKey());
    date.setDate(date.getDate() + days);
    return getDateKey(date);
  }

  function formatRelativeTime(timestamp) {
    if (!timestamp) return '--';
    const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
    if (seconds < 5) return 'vừa xong';
    if (seconds < 60) return `${seconds} giây trước`;
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} phút trước`;
    return formatTime(new Date(timestamp));
  }

  function updateClock() {
    const now = new Date();
    const time = formatTime(now);
    setText('clockValue', time);
    if (state.sensors.updatedAt) {
      setText('lastUpdatedValue', formatRelativeTime(state.sensors.updatedAt));
    }
    renderAlerts();
  }

  function setInputValue(id, value) {
    if (elements[id]) elements[id].value = value ?? '';
  }

  function setChecked(id, checked) {
    if (elements[id]) elements[id].checked = Boolean(checked);
  }

  function setText(id, value) {
    if (elements[id]) elements[id].textContent = value;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
})();
