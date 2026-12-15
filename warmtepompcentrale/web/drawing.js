export function installation(states,hass){


  // =====================================
  // BASISFUNCTIES
  // =====================================

  const num = id => {
    const raw = states[id]?.state;
    if (
      raw == null ||
      ['unknown','unavailable','none',''].includes(
        String(raw).toLowerCase()
      )
    ) return null;

    const n = Number(
      String(raw).replace(',','.')
    );
    return Number.isFinite(n) ? n : null;
  };

  const txt = id =>
    states[id]?.state ?? 'Onbekend';

  const on = id =>
    states[id]?.state === 'on';

  const fmt = (n,d=1) =>
    n === null || !Number.isFinite(n)
      ? '--'
      : n.toFixed(d).replace('.',',');

  const clamp = (n,a,b) =>
    Math.max(a,Math.min(b,n));

  const avg = (a,b) =>
    a === null || b === null ? null : (a+b)/2;

  const safe = v => String(v)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');

  const unit = id =>
    states[id]?.attributes?.unit_of_measurement ?? '';

  // =====================================
  // P1 METER: ACTUEEL NETVERMOGEN
  // De ESP32-P1-meter publiceert standaard kW; als HA W meldt,
  // omrekenen naar kW. Teruglevering is netto export, niet de
  // totale productie van de zonnepanelen.
  // =====================================

  const p1PowerKw = id => {
    const value = num(id);
    if (value === null) return null;
    const u = String(unit(id)).trim().toLowerCase();
    return u === 'w' ? value / 1000 : value;
  };
  const p1ImportKw = p1PowerKw(
    'sensor.esp32_p1_meter_actueel_afgenomen_vermogen'
  );
  const p1ExportKw = p1PowerKw(
    'sensor.esp32_p1_meter_actueel_teruggeleverd_vermogen'
  );

  // =====================================
  // BOILER
  // =====================================

  const boilerTop = num(
    'sensor.warmtepomp_regeling_pt1000_1'
  );

  const boilerMid = num(
    'sensor.daikin_altherma_4_boilertemperatuur'
  );

  const coldWater = num(
    'sensor.warmtepomp_regeling_pt100_1'
  );

  const hotWater = num(
    'sensor.warmtepomp_regeling_pt100_2'
  );

  // =====================================
  // BUFFERVAT
  // =====================================

  const bufferTop = num(
    'sensor.warmtepomp_regeling_pt1000_3'
  );

  const bufferMid = num(
    'sensor.warmtepomp_regeling_pt1000_4'
  );

  const bufferBottom = num(
    'sensor.warmtepomp_regeling_pt1000_2'
  );

  // Arduino 3.1.24: geschatte bruikbare energie boven de
  // actuele gewenste Arduino-aanvoertemperatuur (in kWh).
  const bufferUsableEnergy = num(
    'sensor.warmtepomp_regeling_buffervat_bruikbare_energie_boven_arduino_aanvoer'
  );

  // Actuele voorlaaddoelen uit Arduino MQTT discovery.
  // Entity-ID kan per HA-installatie anders zijn toegekend.
  const goalFrom = ids => {
    for (const id of ids) {
      const val = num(id);
      if (val !== null) return val;
    }
    return null;
  };
  const preloadTopGoal = goalFrom([
    'sensor.warmtepomp_regeling_buffer_actueel_doel_boven',
    'sensor.buffer_actueel_doel_boven',
    'sensor.warmtepomp_regeling_buffer_top_goal_211'
  ]);
  const preloadMidGoal = goalFrom([
    'sensor.warmtepomp_regeling_buffer_actueel_doel_midden',
    'sensor.buffer_actueel_doel_midden',
    'sensor.warmtepomp_regeling_buffer_mid_goal_211'
  ]);

  // =====================================
  // VLOERVERWARMING / ARDUINO
  // =====================================

  const homeSupply = num(
    'sensor.warmtepomp_regeling_pt100_4'
  );

  const homeReturn = num(
    'sensor.warmtepomp_regeling_pt100_3'
  );

  const calculatedMix = num(
    'sensor.warmtepomp_regeling_berekend_mengaandeel'
  );

  const cmd1 = num(
    'sensor.warmtepomp_regeling_werkelijke_klepaansturing'
  );

  const cmd2 = num(
    'sensor.warmtepomp_regeling_klepvraag'
  );

  const mixPercent =
    cmd1 !== null
      ? clamp(cmd1,0,100)
      : cmd2 !== null
        ? clamp(cmd2,0,100)
        : null;

  const maxOpen = num(
    'sensor.warmtepomp_regeling_maximale_klepopening'
  );

  const limited = on(
    'binary_sensor.warmtepomp_regeling_mengklep_begrenzing_actief'
  );

  const limitReason = txt(
    'sensor.warmtepomp_regeling_mengklep_begrenzing_reden'
  );

  const mixMode = txt(
    'sensor.warmtepomp_regeling_mengklep_bedrijfsmodus'
  );

  const fault = txt(
    'sensor.warmtepomp_regeling_storingsoorzaak'
  );

  // STORING: onbekende, normale en lege waarden zijn geen alarm.
  const faultRaw = String(fault ?? '').trim();
  const faultActive = !/^(|geen(?: storing(?:en)?)?|geen fout(?:en)?|none|ok|normaal|normal|unknown|unavailable|onbekend|0|false|niet actief|geen storing aanwezig)$/i.test(faultRaw);
  const faultSerious = /kritiek|critical|ernstig|error|foutcode|alarm|veiligheid|oververhit/i.test(faultRaw);
  const faultShort = faultRaw.length > 55 ? faultRaw.slice(0,52) + '…' : faultRaw;

  // DAGENERGIE: alleen echte dagtellers (kWh); geen integratie
  // van een ogenblikkelijke vermogensmeting in de browser.
  // Via Home Assistant utility_meter kunnen onderstaande IDs
  // worden aangemaakt (dagelijkse cyclus, bron in kWh).
  const dayKwh = id => {
    const e = states[id];
    if (!e || !['kWh'].includes(String(e.attributes?.unit_of_measurement||'').trim())) return null;
    const v = Number(String(e.state).replace(',','.'));
    return Number.isFinite(v) && v >= 0 ? v : null;
  };
  // CV en WW worden afzonderlijk gemeten door het HA-package.
  // De oude totaaltellers worden bewust NIET over CV/WW verdeeld;
  // dat zou onjuiste verbruiken en een onjuiste dag-COP opleveren.
  const electricCvToday = dayKwh('sensor.wp_elektrisch_cv_vandaag');
  const electricWwToday = dayKwh('sensor.wp_elektrisch_ww_vandaag');
  const thermalCvToday = dayKwh('sensor.wp_thermisch_cv_vandaag');
  const thermalWwToday = dayKwh('sensor.wp_thermisch_ww_vandaag');
  const compressorHoursCvToday = num('sensor.wp_compressor_draaiuren_cv_vandaag');
  const compressorHoursWwToday = num('sensor.wp_compressor_draaiuren_ww_vandaag');
  const compressorStartsCvToday = num('sensor.wp_compressor_starts_cv_vandaag');
  const compressorStartsWwToday = num('sensor.wp_compressor_starts_ww_vandaag');
  const dayCOPcvSaved = num('sensor.wp_dag_cop_cv');
  const dayCOPcv = dayCOPcvSaved !== null ? dayCOPcvSaved
    : electricCvToday !== null && thermalCvToday !== null && electricCvToday > 0.01
      ? thermalCvToday / electricCvToday : null;
  // WW-dag-COP uit gemeten WW-energietellers; optionele HA-templatesensor voor historie.
  const dayCOPww = electricWwToday !== null && thermalWwToday !== null && electricWwToday > 0.01
    ? thermalWwToday / electricWwToday : null;

  // Versie 1.1.40: onafhankelijke trigger-dagteller, met herstel na herstart.
  // De oude SQL-dagteller v6 wordt bewust niet meer getoond.
  const defrostCountToday = num('sensor.wp_ontdooicycli_vandaag_v7');
  const fmtHours = h => h === null || !Number.isFinite(h) ? '--' : `${Math.floor(h)}u ${String(Math.floor((h % 1) * 60)).padStart(2,'0')}m`;

  const demand = on(
    'switch.arduino_ethernet_relais_1'
  );

  const floorPump = on(
    'binary_sensor.warmtepomp_regeling_circulatiepomp'
  );

  // Zandloper uitsluitend bij actieve pompstartvertraging.
  // De Arduino geeft dan bij Pomp statusreden:
  // 'Wachten op klepopening: nog 60 s' (aftellend).
  const pumpReasonIds = [
    'sensor.warmtepomp_regeling_pomp_statusreden',
    'sensor.warmtepomp_regeling_pompstatusreden',
    'sensor.warmtepomp_regeling_pomp_status_reden'
  ];
  const pumpReasonEntity = pumpReasonIds
    .map(id => states[id])
    .find(e => e && !['unknown','unavailable'].includes(
      String(e.state).toLowerCase()
    )) || Object.entries(states)
      .filter(([id]) => /^sensor\.warmtepomp_regeling_/.test(id)
        && /pomp/.test(id) && /(status|reden)/.test(id))
      .map(([,e]) => e)
      .find(e => /wachten op klepopening/i.test(String(e.state)));
  const pumpWaiting = !floorPump &&
    /wachten op klepopening/i.test(
      String(pumpReasonEntity?.state ?? '')
    );

  // =====================================
  // KAMERTEMPERATUREN
  // =====================================

  const roomCurrent = num(
    'sensor.xiaomi_klimaat_gateway_temperatuur'
  );

  // De Arduino schat het thermische vermogen naar de woning over
  // de laatste 60 seconden; onbekende waarde blijft zichtbaar als --.
  const houseHeatKw = num('sensor.warmtepomp_regeling_woning_thermisch_vermogen_geschat');

  const thermostat =
    states['climate.arduino_ethernet_woonkamer'];

  const rawTarget =
    thermostat?.attributes?.temperature;

  const target =
    rawTarget == null || rawTarget === ''
      ? NaN
      : Number(String(rawTarget).replace(',','.'));

  const roomTarget =
    Number.isFinite(target) ? target : null;

  // Kamerthermostaten: gebruik bekende Arduino-ID, anders unieke kamerthermostaat.
  const findRoomClimate = room => {
    const exact = states['climate.arduino_ethernet_' + room] || states['climate.arduino_ethernet_' + room.replace(/_/g,'')];
    if (exact) return exact;
    const matches = Object.values(states).filter(e =>
      e.entity_id?.startsWith('climate.') &&
      ([e.entity_id, e.attributes?.friendly_name].some(v => {
        const normalized = String(v || '').toLowerCase().replace(/[^a-z0-9]+/g,'_');
        return ('_' + normalized + '_').includes('_' + room + '_') ||
          ('_' + normalized + '_').includes('_' + room.replace(/_/g,'') + '_');
      })));
    return matches.length === 1 ? matches[0] : null;
  };
  const roomValue = (e, key) => {
    const v = e?.attributes?.[key];
    if (v == null || v === '' || ['unknown','unavailable'].includes(e?.state)) return null;
    const n = Number(String(v).replace(',','.'));
    return Number.isFinite(n) ? n : null;
  };
  const roomRows = [
    ['Badkamer', findRoomClimate('badkamer')],
    ['Woonkamer', thermostat],
    ['Toilet', findRoomClimate('toilet')],
    ['Zolder', findRoomClimate('zolder')],
    ['Slaapkamer 1', findRoomClimate('slaapkamer_1')],
    ['Slaapkamer 2', findRoomClimate('slaapkamer_2')],
    ['Slaapkamer 3', findRoomClimate('slaapkamer_3')]
  ];

  const hvacAction =
    thermostat?.attributes?.hvac_action ??
    'unknown';

  // =====================================
  // DAIKIN ALTHERMA 4
  // =====================================

  // Trend van alle getoonde watertemperaturen, per dashboardkaart onthouden.
  // Update alleen bij een echte temperatuurverandering: de
  // driehoekjes verdwijnen dus niet door update_timer: 1000.
  const tempTrendCache = this.__wpTempTrendCache ||
    (this.__wpTempTrendCache = {});
  const getTempTrend = (key, value) => {
    if (value === null || !Number.isFinite(value)) {
      delete tempTrendCache[key];
      return null;
    }
    const previous = tempTrendCache[key];
    if (!previous) {
      tempTrendCache[key] = {value, direction: null};
      return null;
    }
    const difference = value - previous.value;
    if (Math.abs(difference) >= 0.05) {
      previous.value = value;
      previous.direction = difference > 0 ? 'up' : 'down';
    }
    return previous.direction;
  };

  // Versie 1.0.7: gebruik uitsluitend de WP-waterzijde.
  // Home Assistant kan oude entiteit-ID's bewaren na een naamswijziging.
  // Daarom selecteren we op sensor-ID OF de naam van de PHE-sensor.
  const daikinReading = (ids, namePattern) => {
    const match = ids.map(id => states[id]).find(e =>
      e && Number.isFinite(Number(e.state)) &&
      !['unknown', 'unavailable'].includes(String(e.state).toLowerCase())
    ) || Object.entries(states).filter(([id]) =>
      id.startsWith('sensor.daikin_altherma_4_')
    ).map(([, e]) => e).find(e =>
      namePattern.test(String(e.attributes?.friendly_name || '')) &&
      Number.isFinite(Number(e.state))
    );
    return match ? Number(match.state) : null;
  };

  const wpSupply = daikinReading(
    ['sensor.daikin_altherma_4_aanvoertemperatuur_warmtewisselaar',
     'sensor.daikin_altherma_4_wp_aanvoer_platenwarmtewisselaar_phe'],
    /WP aanvoer.*platenwarmtewisselaar|leaving water.*PHE/i
  );

  const wpReturn = daikinReading(
    ['sensor.daikin_altherma_4_wp_retour_naar_platenwarmtewisselaar',
     'sensor.daikin_altherma_4_retourwatertemperatuur'],
    /WP retour.*platenwarmtewisselaar|retourwatertemperatuur/i
  );
  const wpSupplyTrend = getTempTrend('wpSupply', wpSupply);
  const wpReturnTrend = getTempTrend('wpReturn', wpReturn);

  // Zelfde trenddriehoekjes voor boiler, buffer, vloer en leidingen.
  // Alleen daadwerkelijke sensors; voorlaaddoelen zijn geen metingen.
  const boilerTopTrend = getTempTrend('boilerTop', boilerTop);
  const boilerMidTrend = getTempTrend('boilerMid', boilerMid);
  const bufferTopTrend = getTempTrend('bufferTop', bufferTop);
  const bufferMidTrend = getTempTrend('bufferMid', bufferMid);
  const bufferBottomTrend = getTempTrend('bufferBottom', bufferBottom);
  const homeSupplyTrend = getTempTrend('homeSupply', homeSupply);
  const homeReturnTrend = getTempTrend('homeReturn', homeReturn);
  const hotWaterTrend = getTempTrend('hotWater', hotWater);
  const coldWaterTrend = getTempTrend('coldWater', coldWater);

  // Kies voor getoonde WP-aanvoer EN historie exact dezelfde entiteit.
  // Als HA een oude entity_id na hernoemen bewaart, zoek ook op friendly_name.
  const wpWantedIds = [
    'sensor.daikin_altherma_4_aanvoerdoeltemperatuur_hoofdzone',
    'sensor.daikin_altherma_4_wp_gewenste_aanvoer_hoofdzone'
  ];
  const wpWantedEntity = wpWantedIds.find(id => {
    const e=states[id];
    return e && Number.isFinite(Number(e.state)) &&
      !['unknown','unavailable',''].includes(String(e.state).toLowerCase());
  }) || Object.entries(states).find(([id,e]) =>
    id.startsWith('sensor.daikin_altherma_4_') &&
    /WP gewenste aanvoer.*hoofdzone/i.test(String(e.attributes?.friendly_name || '')) &&
    Number.isFinite(Number(e.state)) &&
    !['unknown','unavailable',''].includes(String(e.state).toLowerCase())
  )?.[0] || null;
  const wpWanted = wpWantedEntity ? Number(states[wpWantedEntity].state) : null;

  const outside = num(
    'sensor.daikin_altherma_4_buitentemperatuur'
  );
  // Pas de buitentrend bepalen nadat 'outside' is geïnitialiseerd.
  const outsideTrend = getTempTrend('outside', outside);

  const flow = num(
    'sensor.daikin_altherma_4_debiet'
  );

  const pumpPct = num(
    'sensor.daikin_altherma_4_circulatiepompsnelheid'
  );

  const compressor = on(
    'binary_sensor.daikin_altherma_4_compressor'
  );

  // De Arduino geeft deze binary_sensor zelf via MQTT door.
  const preloadRaw = states['binary_sensor.warmtepomp_regeling_buffervoorladen_actief']?.state;
  const preloadOn = preloadRaw === 'on';
  // Tijdsduur huidige voorlaadperiode, afgeleid van de overgang van de aan/uit sensor.
  // Na een Home Assistant-herstart kan de looptijd tijdelijk opnieuw beginnen.
  const preloadChanged = states['binary_sensor.warmtepomp_regeling_buffervoorladen_actief']?.last_changed;
  const preloadMinutes = preloadOn && preloadChanged
    ? Math.max(0, Math.floor((Date.now() - new Date(preloadChanged).getTime()) / 60000)) : null;
  const preloadDuration = preloadMinutes === null ? '--' :
    `${Math.floor(preloadMinutes / 60)}u ${String(preloadMinutes % 60).padStart(2,'0')}m`;
  const daikinOffset = num('sensor.warmtepomp_regeling_daikin_stooklijncorrectie_actueel');
  const daikinDifference = num('number.warmtepomp_regeling_daikin_stooklijn_verschil');
  const preloadPhase = txt('sensor.warmtepomp_regeling_buffervoorladen_actuele_fase') || 'Niet beschikbaar';
  const wwUseDetected = on('binary_sensor.warmtepomp_regeling_ww_verbruik_gedetecteerd');


  const pump = on(
    'binary_sensor.daikin_altherma_4_circulatiepomp'
  );

  const cop = num(
    'sensor.daikin_altherma_4_cop'
  );

  const electric = num(
    'sensor.daikin_altherma_4_opgenomen_vermogen'
  );

  const thermal = num(
    'sensor.daikin_altherma_4_thermisch_vermogen_warmtepomp'
  );

  const wpStatus = txt(
    'sensor.daikin_altherma_4_3_wegklep_functie'
  );

  const daikinMix = txt(
    'sensor.daikin_altherma_4_mengklepstand'
  );

  const status = String(wpStatus).toLowerCase();

  const defrost =
    states['binary_sensor.daikin_altherma_4_ontdooien_actief_discrete_input']?.state === 'on';
  // 1.1.22: lees bestaande ontdooihistorie via Recorder-SQL.
  // SQL levert het laatste echte AAN->UIT-paar (eindtijd + duur).
  // De oude herstelbare sensors blijven terugval bij opschonen van Recorder.
  const sqlEndSeconds = num('sensor.wp_ontdooiing_recorder');
  const sqlEntity = states['sensor.wp_ontdooiing_recorder'];
  const sqlEndMs = sqlEndSeconds === null ? NaN : sqlEndSeconds * 1000;
  const savedEndRaw = states['sensor.wp_ontdooitijd_laatst_bevestigd']?.state;
  const savedEndMs = savedEndRaw && !['unknown','unavailable','none',''].includes(String(savedEndRaw).toLowerCase())
    ? Date.parse(savedEndRaw) : NaN;
  const validDefrostTime = ms =>
    Number.isFinite(ms) && ms > Date.UTC(2020,0,1) && ms <= Date.now() + 60000;
  const sqlValid = validDefrostTime(sqlEndMs);
  const savedValid = validDefrostTime(savedEndMs);
  const preferSql = sqlValid && (!savedValid || sqlEndMs >= savedEndMs);
  const hasDefrostHistory = sqlValid || savedValid;
  const lastDefrostMs = preferSql ? sqlEndMs : savedValid ? savedEndMs : sqlEndMs;
  const minutesSinceDefrost = hasDefrostHistory
    ? Math.max(0, Math.floor((Date.now()-lastDefrostMs)/60000)) : null;
  const ageText = minutesSinceDefrost === null ? 'Wacht op meting' :
    minutesSinceDefrost < 60 ? `${minutesSinceDefrost} min` :
    minutesSinceDefrost < 1440 ? `${Math.floor(minutesSinceDefrost/60)}u ${String(minutesSinceDefrost%60).padStart(2,'0')}m` :
    `${Math.floor(minutesSinceDefrost/1440)}d ${Math.floor((minutesSinceDefrost%1440)/60)}u`;
  const defrostAge = defrost ? 'Nu actief' : ageText;
  const rawSqlDuration = sqlEntity?.attributes?.duur_min;
  const sqlDuration = rawSqlDuration === null || rawSqlDuration === undefined ||
    rawSqlDuration === '' ? null : Number(rawSqlDuration);
  const validSqlDuration = Number.isFinite(sqlDuration) && sqlDuration >= 0 ? sqlDuration : null;
  const savedDuration = num('sensor.wp_ontdooiduur_laatst_bevestigd');
  const lastDefrostDuration = preferSql ? validSqlDuration :
    (savedDuration === null ? validSqlDuration : savedDuration);
  const defrostDurationText = lastDefrostDuration === null ? 'Nog geen meting' :
    `${lastDefrostDuration.toFixed(1).replace('.',',')} min`;


  let mode = 'Onbekend';

  if (
    /tapwater|warmwater|warm water|dhw|boiler|tank heating|sww/.test(status) ||
    status.trim() === 'ww'
  ) {
    mode = 'WW';
  } else if (
    /ruimteverwarming|verwarming|verwarmen|heating|cv|buffer/.test(status)
  ) {
    mode = 'CV';
  }

  // =====================================
  // POSITIES
  // =====================================

  const floorTempX = 600;

  const floorPumpX = 705;
  const floorPumpY = 270;

  const mixX = 830;
  const mixY = 270;

  const bufferX = 1060;
  const bufferRight = 1236;

  const daikinX = 1250;
  const daikinY = 130;

  const pumpX = 1370;
  const pumpY = 130;

  const unitShift = 310;

  // Buffervat:
  // Aanvoer links en rechts: y=270
  // Retour links en rechts: y=580

  const bufferSupplyY = 270;
  const bufferReturnY = 580;

  // Vloerverwarming:
  // De lussen blijven bijna tot onderaan.
  const floorSupplyY = 255;
  const floorLoopBottom = 620;

  // De externe retour is volledig recht.
  const floorReturnY = 580;

  const polar = (x,y,r,a) => ({
    x: x+r*Math.cos(a*Math.PI/180),
    y: y+r*Math.sin(a*Math.PI/180)
  });

  const dv = polar(
    daikinX,daikinY,24,
    mode === 'WW'
      ? 180
      : mode === 'CV'
        ? 90
        : 0
  );

  const mixAngle =
    mixPercent === null
      ? null
      : 90-mixPercent*0.9;

  const mv =
    mixAngle === null
      ? null
      : polar(mixX,mixY,24,mixAngle);

  // Stroomstrepen op de bestaande leidingen, alleen bij actieve pomp.
  const movingPipe = (d,active,stroke) => !active ? '' : `
    <path d="${d}" fill="none" stroke="${stroke}"
      stroke-width="3.2" stroke-linecap="round"
      stroke-dasharray="4 23" opacity=".9" pointer-events="none">
      <animate attributeName="stroke-dashoffset" from="27" to="0"
        dur="1.15s" repeatCount="indefinite"/>
    </path>`;

  // =====================================
  // GESCHATTE DOUCHETIJD
  // =====================================

  let fraction = null;

  if (
    boilerTop !== null &&
    boilerMid !== null
  ) {
    if (boilerTop <= 40) {
      fraction = 0;
    } else if (boilerMid < 40) {
      fraction =
        .5*(boilerTop-40) /
        Math.max(.1,boilerTop-boilerMid);
    } else {
      fraction =
        .5+.5*(boilerMid-40) /
        Math.max(.1,boilerMid-20);
    }

    fraction = clamp(fraction,0,1);
  }

  let shower = '--:--';

  if (fraction !== null) {
    const averageHot =
      (boilerTop+Math.max(40,boilerMid))/2;

    const mixedLitres =
      300*fraction *
      Math.max(0,averageHot-18)/22;

    const sec = Math.floor(
      Math.max(0,mixedLitres/12)*60
    );

    shower =
      `${Math.floor(sec/60)}:` +
      `${String(sec%60).padStart(2,'0')}`;
  }

  // =====================================
  // TEMPERATUURKLEUREN
  // =====================================

  const stops = [
    [15,[93,207,255]],
    [20,[37,143,240]],
    [25,[25,75,186]],
    [28,[128,67,147]],
    [30,[200,78,119]],
    [32,[238,107,117]],
    [35,[239,63,72]],
    [40,[232,40,56]],
    [45,[175,18,35]],
    [55,[112,5,19]],
    [70,[80,0,12]]
  ];

  const color = t => {
    if (t === null) return '#64748b';

    if (t <= stops[0][0])
      return 'rgb(93,207,255)';

    for (let i=1;i<stops.length;i++) {
      const a=stops[i-1];
      const b=stops[i];

      if (t<=b[0]) {
        const k=clamp(
          (t-a[0])/(b[0]-a[0]),0,1
        );

        const rgb=a[1].map((v,j)=>
          Math.round(v+(b[1][j]-v)*k));

        return `rgb(${rgb.join(',')})`;
      }
    }

    return 'rgb(80,0,12)';
  };

  // History v2: gebruik een echte listener op de button-card.
  // Inline SVG-onclick en native SVG-links worden niet in iedere
  // Companion-app/WebView betrouwbaar uitgevoerd.
  const historyTargets = [];
  const historyHit = (x,y,w,h,id,label='') => {
    if (!id || !states[id]) return '';
    historyTargets.push({x,y,w,h,id,label:label || id});
    return '';
  };

  // De button-card blijft bij update_timer bestaan. Installeer de
  // listener daarom eenmaal; nieuwe SVG-rects worden via het
  // eventpad automatisch herkend na iedere hertekening.
  const historyCard = this;

  // Sta native knijpzoom toe in mobiele browsers/WebViews die de
  // viewportinstelling respecteren. De zoomknoppen hieronder zijn
  // de betrouwbare terugval voor de Companion-app.
  const viewportMeta = typeof document !== 'undefined'
    ? document.querySelector('meta[name="viewport"]') : null;
  if (viewportMeta && !historyCard.__wpViewportZoomV6) {
    const parts = String(viewportMeta.content || '')
      .split(',')
      .map(part => part.trim())
      .filter(part =>
        !/^user-scalable\s*=/i.test(part) &&
        !/^maximum-scale\s*=/i.test(part)
      );
    parts.push('maximum-scale=5', 'user-scalable=yes');
    viewportMeta.content = parts.join(', ');
    historyCard.__wpViewportZoomV6 = true;
  }

  // Stable tap handling: select the entity at pointerdown and carry
  // only its ID across the one-second SVG refresh. A release must be
  // a short, stationary gesture; scrolling and pinching never open a popup.
  if (historyCard?.__wpInteractionClickV6) {
    historyCard.removeEventListener('click', historyCard.__wpInteractionClickV6, true);
    delete historyCard.__wpInteractionClickV6;
  }
  if (historyCard?.__wpHistoryClickV3) {
    historyCard.removeEventListener('click', historyCard.__wpHistoryClickV3, true);
    delete historyCard.__wpHistoryClickV3;
  }
  if (historyCard && typeof historyCard.addEventListener === 'function' && !historyCard.__wpTapV37) {
    const resolveTarget = event => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
      const zoom = path.find(node=>node?.dataset?.zoomAction);
      if(zoom) return {kind:'zoom',id:zoom.dataset.zoomAction};
      const direct = path.find(node=>node?.dataset?.moreInfoId);
      if(direct) return {kind:'entity',id:direct.dataset.moreInfoId};
      const hit = path.find(node=>node?.dataset?.historyId && node?.ownerSVGElement);
      const svg = hit?.ownerSVGElement || path.find(node=>node?.tagName?.toLowerCase()==='svg' && node.querySelector?.('.history-touch-targets'));
      const overlay = svg?.querySelector('.history-touch-targets');
      if(!svg || !overlay) return null;
      const matrix = svg.getScreenCTM();
      if(!matrix) return hit?{kind:'entity',id:hit.dataset.historyId}:null;
      let xy;
      try {
        const point=svg.createSVGPoint();
        point.x=event.clientX; point.y=event.clientY;
        xy=point.matrixTransform(matrix.inverse());
      } catch(e) {return hit?{kind:'entity',id:hit.dataset.historyId}:null;}
      let best=null,score=Infinity;
      for(const rect of overlay.querySelectorAll('rect[data-history-id]')){
        const box=rect.getBBox();
        if(xy.x<box.x || xy.x>box.x+box.width || xy.y<box.y || xy.y>box.y+box.height) continue;
        const d=rect.dataset,x=Number(d.sourceX),y=Number(d.sourceY),w=Number(d.sourceW),h=Number(d.sourceH);
        const dx=Math.max(x-xy.x,0,xy.x-(x+w)),dy=Math.max(y-xy.y,0,xy.y-(y+h));
        // Prefer a real visible control over another control's padded edge,
        // and then prefer the nearest center.
        const distance=Math.hypot(dx,dy)*10000+Math.hypot(x+w/2-xy.x,y+h/2-xy.y);
        if(distance<score){score=distance;best=rect;}
      }
      return best?{kind:'entity',id:best.dataset.historyId}:null;
    };
    const activate = target => {
      if(target.kind==='zoom'){
        const current=clamp(Number(historyCard.__wpSchemaZoomV6||1),.75,2.5);
        historyCard.__wpSchemaZoomV6=target.id==='in'?Math.min(2.5,current+.25):target.id==='out'?Math.max(.75,current-.25):1;
        if(typeof historyCard.requestUpdate==='function')historyCard.requestUpdate();
        return;
      }
      if(target.id)historyCard.dispatchEvent(new CustomEvent('hass-more-info',{
        detail:{entityId:target.id},bubbles:true,composed:true
      }));
    };
    let gesture=null,lastTap=null;
    const onDown=event=>{
      if(event.isPrimary===false || (event.button!==undefined && event.button!==0))return;
      const target=resolveTarget(event);
      if(!target)return;
      if(gesture)gesture.cleanup();
      // Window/document listeners survive replacement of the pressed SVG
      // and also catch release when a touch pointer loses implicit capture.
      const doc=historyCard.ownerDocument||document;
      const x=event.clientX,y=event.clientY,pid=event.pointerId,time=Date.now();
      const g={target,pid,x,y,time,cancelled:false,cleanup:null};
      const cleanup=()=>{
        doc.removeEventListener('pointermove',onMove,true);
        doc.removeEventListener('pointerup',onUp,true);
        doc.removeEventListener('pointercancel',onCancel,true);
        doc.removeEventListener('pointerdown',onSecond,true);
        clearTimeout(g.expiry);
        if(gesture===g)gesture=null;
      };
      const onMove=e=>{
        if(e.pointerId===pid && Math.hypot(e.clientX-x,e.clientY-y)>14)g.cancelled=true;
      };
      const onCancel=e=>{if(e.pointerId===pid)cleanup();};
      const onSecond=e=>{if(e.pointerId!==pid){g.cancelled=true;cleanup();}};
      const onUp=e=>{
        if(e.pointerId!==pid)return;
        const valid=!g.cancelled && Date.now()-time<1500 && Math.hypot(e.clientX-x,e.clientY-y)<=14;
        cleanup();
        if(!valid)return;
        e.preventDefault();
        e.stopImmediatePropagation();
        lastTap={x:e.clientX,y:e.clientY,until:Date.now()+850};
        activate(target);
      };
      g.cleanup=cleanup;
      gesture=g;
      doc.addEventListener('pointermove',onMove,{capture:true,passive:true});
      doc.addEventListener('pointerup',onUp,{capture:true,passive:false});
      doc.addEventListener('pointercancel',onCancel,true);
      doc.addEventListener('pointerdown',onSecond,true);
      g.expiry=setTimeout(cleanup,1800);
    };
    const onClick=event=>{
      // Suppress the synthetic click following a successful touch/pointer release.
      if(lastTap && Date.now()<lastTap.until && Math.hypot(event.clientX-lastTap.x,event.clientY-lastTap.y)<24){
        event.preventDefault();event.stopImmediatePropagation();lastTap=null;return;
      }
      const target=resolveTarget(event);
      if(!target)return;
      event.preventDefault();event.stopImmediatePropagation();activate(target);
    };
    historyCard.addEventListener('pointerdown',onDown,true);
    historyCard.addEventListener('click',onClick,true);
    historyCard.__wpTapV37={onDown,onClick};
  }

  const schemaZoom = clamp(
    Number(historyCard?.__wpSchemaZoomV6 || 1), 0.75, 2.5
  );

  const historyOverlay = () => {
    const touchScreen = typeof window !== 'undefined' && (
      (window.matchMedia && window.matchMedia('(any-pointer: coarse)').matches) ||
      window.innerWidth < 720
    );
    const rectangles = historyTargets.map(t => {
      // At least roughly 44 CSS pixels on the narrow 1050px SVG,
      // without the large ambiguous overlap of the old hit areas.
      const hitWidth = touchScreen ? Math.max(t.w,108) : t.w;
      const hitHeight = touchScreen ? Math.max(t.h,76) : t.h;
      const hitX = t.x + (t.w-hitWidth)/2;
      const hitY = t.y + (t.h-hitHeight)/2;
      return `<rect x="${hitX}" y="${hitY}"
        width="${hitWidth}" height="${hitHeight}"
        data-history-id="${safe(t.id)}"
        data-source-x="${t.x}" data-source-y="${t.y}"
        data-source-w="${t.w}" data-source-h="${t.h}"
        fill="#ffffff" fill-opacity="0.001" stroke="none"
        style="cursor:pointer;pointer-events:all;touch-action:manipulation"/>`;
    });
    return `<g class="history-touch-targets">${rectangles.join('')}</g>`;
  };
  const existingEntity = (...ids) => ids.find(id => states[id]) || null;



  // =====================================
  // SVG-TEKENFUNCTIES
  // =====================================

  // Breedteschatting voor gecentreerde SVG-tekst.
  const temperatureTextWidth = (value,fontSize) => {
    const widths = {' ':0.32, ',':0.30, '.':0.30, '/':0.36,
                    '°':0.48, 'C':0.68, '-':0.38};
    return [...String(value)].reduce((w,c) =>
      w + (widths[c] ?? (/[0-9]/.test(c) ? 0.59 : 0.57)),0) * fontSize;
  };

  // Uniforme trenddriehoekjes: overal dezelfde stijl, links van de
  // temperatuur, met de onderzijde gelijk aan de cijferbasislijn.
  // De visuele hoogte wordt begrensd op 14 px; dat is exact de maat
  // die in het buffervat bij de bovenste twee waarden goed bevalt.
  const trendTriangle = (x,baseline,direction,height=14,color=null) => {
    if (direction !== 'up' && direction !== 'down') return '';
    const width = height * 0.82;
    const top = baseline - height;
    const points = direction === 'up'
      ? `${x},${baseline} ${x + width/2},${top} ${x + width},${baseline}`
      : `${x},${top} ${x + width/2},${baseline} ${x + width},${top}`;
    const fill = color || (direction === 'up' ? '#ffb3b3' : '#9fe4ff');
    return `<polygon points="${points}"
      fill="${fill}" stroke="#f2f7ff" stroke-opacity="0.24"
      stroke-width="0.6" style="pointer-events:none"/>`;
  };

  const trendBeforeText = (x,baseline,direction,value,fontSize=16,color=null) => {
    if (direction !== 'up' && direction !== 'down') return '';
    const triangleHeight = Math.min(fontSize, 14);
    const triangleWidth = triangleHeight * 0.82;
    const gap = Math.max(2, Math.round(fontSize * 0.24));
    const left = x - (temperatureTextWidth(value,fontSize) / 2) - gap - triangleWidth;
    return trendTriangle(left, baseline, direction, triangleHeight, color);
  };

  const pipeBox = (x,y,value,kind='hot',trend=null) => {
    const c = {
      hot:['#8f3b2a','#ffb18a'],
      cold:['#1f4f7a','#87ceff'],
      mix:['#7d6323','#ffd27a']
    }[kind];

    return `
      <g transform="translate(${x-50} ${y-17})">
        <rect
          width="100" height="34"
          rx="10"
          fill="${c[0]}"
          stroke="${c[1]}"
          stroke-width="2"/>

        <text
          x="${trend ? 56 : 50}" y="23"
          text-anchor="middle"
          font-size="16"
          font-weight="bold"
          fill="#fff">
          ${safe(value)}
        </text>
        ${trendBeforeText(trend ? 56 : 50,23,trend,value,16)}
      </g>`;
  };

  const inside = (x,y,label,value,trend=null) => `
    <text
      x="${x}" y="${y}"
      text-anchor="middle"
      class="inside"
      style="font-size:13px">
      ${safe(label)}
    </text>

    <text
      x="${x}" y="${y+23}"
      text-anchor="middle"
      class="inside"
      style="font-size:16px; font-weight:700">
      ${safe(value)}
    </text>
    ${trendBeforeText(x,y+23,trend,value,16)}
  `;

  // Bij actief voorladen: actuele temperatuur en doel naast elkaar.
  // De doelwaarde staat geel, en ontbreekt volledig buiten voorladen.
  const insideBuffer = (x,y,label,actual,goal,trend=null) => {
    if (!preloadOn || goal === null) {
      return inside(x,y,label,`${fmt(actual)} °C`,trend);
    }
    return `
      <text x="${x}" y="${y}" text-anchor="middle"
            class="inside" style="font-size:13px">${safe(label)}</text>
      <text x="${x}" y="${y+23}" text-anchor="middle"
            class="inside" style="font-size:14px;font-weight:700">
        <tspan fill="#ffffff">${safe(fmt(actual))}</tspan>
        <tspan fill="#cbd9e7"> / </tspan>
        <tspan fill="#ffdc91">${safe(fmt(goal))} °C</tspan>
      </text>
      ${trendBeforeText(x,y+23,trend,
         `${fmt(actual)} / ${fmt(goal)} °C`,14)}
      <text x="${x}" y="${y+39}" text-anchor="middle"
            fill="#ffdc91" style="font-size:10px">actueel / voorlaaddoel</text>
    `;
  };

  const tank = (x,gradient) => `
    <rect
      x="${x}" y="232"
      width="176" height="410"
      rx="39"
      fill="url(#metal)"/>

    <rect
      x="${x+12}" y="244"
      width="152" height="386"
      rx="29"
      fill="url(#${gradient})"
      stroke="#eaf4ff"
      stroke-width="3"/>

    <path
      d="M${x+26} 258 V615"
      stroke="#fff"
      opacity=".18"
      stroke-width="9"
      stroke-linecap="round"/>
  `;

  // Kleine, zelfstandige vectorpictogrammen voor de informatievakken.
  // Coördinaten zijn lokaal in een 24x24 raster; geen externe iconen nodig.
  const copIconHref = './asset_a707941fac2379dd.png';
  const diagIcon = (x,y,kind,color='#90bde0') => {
    if (kind === 'cop') {
      return `<image href="${copIconHref}" x="${x-4}" y="${y-2}" width="32" height="32" preserveAspectRatio="xMidYMid meet" opacity="0.96"/>`;
    }
    const shapes = {
      trend: '<path d="M3 17L9 11l4 4 8-10"/><path d="M16 5h5v5"/>',
      cycle: '<path d="M20 8A8 8 0 0 0 6 6L4 8"/><path d="M4 3v5h5"/><path d="M4 16a8 8 0 0 0 14 2l2-2"/><path d="M20 21v-5h-5"/>',
      frost: '<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17"/><path d="M9 4l3 3 3-3M9 20l3-3 3 3"/>',
      gauge: '<path d="M4 18a9 9 0 1 1 16 0"/><path d="M12 16l4-5"/><circle cx="12" cy="16" r="1" fill="currentColor" stroke="none"/>',
      bolt: '<path d="M13 2 5 13h7l-1 9 8-12h-7z"/>',
      solar: '<circle cx="9" cy="7" r="3"/><path d="M9 1v2M9 11v2M3 7H1M17 7h-2M4 2l1.5 1.5M14 12l-1.5-1.5M14 2l-1.5 1.5"/><path d="M4 16h15l2 5H2zM6 16l-1 5M17 16l1 5M4 19h15"/>',
      heat: '<path d="M7 19c-5-4 5-6 0-12M12 19c-5-4 5-6 0-12M17 19c-5-4 5-6 0-12"/>',
      home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
      droplet: '<path d="M12 2C8 9 5 12 5 16a7 7 0 0 0 14 0c0-4-3-7-7-14z"/>'
    };
    return `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" opacity="0.92">${shapes[kind] || ''}</g>`;
  };

  const metric = (x,y,w,label,value,accent,iconKind=null) => `
    <rect
      x="${x}" y="${y}"
      width="${w}" height="100"
      rx="11"
      fill="#203047"
      stroke="#344d69"/>

    <text
      x="${x+12}" y="${y+27}"
      class="small">
      ${safe(label)}
    </text>

    <text
      x="${x+12}" y="${y+67}"
      font-size="20"
      font-weight="bold"
      fill="${accent}">
      ${safe(value)}
    </text>
    ${iconKind ? diagIcon(x+w-35,y+12,iconKind,accent) : ''}
  `;

  // =====================================
  // VLOERVERWARMINGSLUSSEN
  // =====================================

  // 25 horizontale stukken.
  // De laatste lus ligt op y=620.
  // De aansluiting gaat binnen het vak
  // terug naar y=580, zodat de retour
  // buiten het vak kaarsrecht loopt.

  const loopCount = 25;
  const loopTop = 255;
  const loopBottom = 620;

  const loopStep =
    (loopBottom-loopTop)/(loopCount-1);

  let floorMeander = 'M540 255';

  for (let i=0;i<loopCount;i++) {
    floorMeander +=
      ` H${i%2===0 ? 382 : 518}`;

    if (i<loopCount-1) {
      floorMeander +=
        ` V${(
          loopTop+(i+1)*loopStep
        ).toFixed(2)}`;
    }
  }

  // Laatste bocht uitsluitend binnen
  // het vloerverwarmingsvak.
  floorMeander += ' H530 V580 H540';

  // =====================================
  // ANIMATIES
  // =====================================

  // Actuele lokale tijd van het apparaat waarop het dashboard draait.
  const digitalClock = new Date().toLocaleTimeString('nl-NL', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false
  });

  const now = Date.now()/1000;

  const fanAngle = (now%2)*180;
  const pumpAngle = (now%1.3)/1.3*360;
  const floorAngle = (now%1.6)/1.6*360;

  const fanBlades =
    [0,60,120,180,240,300].map(a=>`
      <path
        d="M1417 345
           C1421 312 1448 292 1470 303
           C1463 330 1438 350 1417 352 Z"
        transform="rotate(${a} 1417 348)"
        fill="#bbcee2"
        stroke="#7b92ac"
        stroke-width="1.5"/>
    `).join('');

  const blades = (x,y) =>
    [0,120,240].map(a=>`
      <path
        d="M${x} ${y-2}
           Q${x-6} ${y-18}
            ${x+9} ${y-15}
           Q${x+11} ${y-5}
            ${x} ${y+2} Z"
        transform="rotate(${a} ${x} ${y})"
        fill="#d9ecff"/>
    `).join('');

  const pumpSVG = (
    x,y,r,running,angle,duration
  ) => `
    <circle
      cx="${x}" cy="${y}"
      r="${r}"
      fill="#38526d"
      stroke="${running
        ? '#35d6a4'
        : '#71819a'}"
      stroke-width="4"/>

    <g>
      ${running ? `
        <animateTransform
          attributeName="transform"
          type="rotate"
          from="${angle} ${x} ${y}"
          to="${angle+360} ${x} ${y}"
          dur="${duration}s"
          repeatCount="indefinite"/>
      ` : ''}

      ${blades(x,y)}
    </g>

    <circle
      cx="${x}" cy="${y}"
      r="5"
      fill="#e1f1ff"/>
  `;

  // =====================================
  // SYMMETRISCHE SNEEUWVLOK
  // =====================================

  const snowArms =
    [0,60,120,180,240,300].map(a=>`
      <g transform="rotate(${a})">
        <path
          d="M0 0 V-18
             M-5 -12 L0 -17 L5 -12
             M-4 -8 L0 -12 L4 -8"
          fill="none"
          stroke-linecap="round"
          stroke-linejoin="round"/>
      </g>
    `).join('');

  // =====================================
  // VOLLEDIGE INSTALLATIETEKENING
  // =====================================

  const wpState = id => states[id]?.state;
const stateLabel = id => wpState(id)==='on' ? 'AAN' : wpState(id)==='off' ? 'UIT' : 'Onbekend';
const compressorRaw = states['binary_sensor.daikin_altherma_4_compressor']?.state;
const fanRunning = !defrost && (compressor || ((compressorRaw===undefined || ['unknown','unavailable'].includes(compressorRaw)) && pump && electric!==null && thermal!==null && electric>0 && thermal>0));
// Visual speed estimate from electrical input, not a measured fan RPM.
const fanUnit = states['sensor.daikin_altherma_4_opgenomen_vermogen']?.attributes?.unit_of_measurement;
const fanKw = Math.max(0,(electric??0)/(fanUnit==='W'?1000:1));
const fanPeriod = 3200-2550*Math.min(1,fanKw/3);
const fanPhase = (Date.now()%fanPeriod)/fanPeriod;
const statusLabel = faultActive ? 'Storing: '+faultShort : defrost ? 'Ontdooien actief' : preloadOn ? 'Buffervat voorladen' : compressor ? (mode==='WW'?'Tapwater actief':mode==='CV'?'Ruimteverwarming actief':'Compressor actief') : wpState('binary_sensor.daikin_altherma_4_compressor')==='off'?'Compressor in rust':'Status onbekend';
const accent = faultActive?'#ff7474':defrost?'#8fdaff':preloadOn?'#ffba81':'#85e7bb';
const t = (x,y,v,size=20,color='#f2f7ff',weight=500,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${color}" stroke="#091421" stroke-opacity=".35" stroke-width=".7" paint-order="stroke">${safe(v)}</text>`;
// Find the installed Home Assistant weather entity automatically.
// Prefer Home/forecast_home and entities capable of returning daily forecasts.
const whass=typeof hass!=='undefined'?hass:this.hass;
const weatherEntities=Object.values(states).filter(e=>e?.entity_id?.startsWith('weather.') && !['unknown','unavailable'].includes(e.state));
const preferredWeather=['weather.forecast_home','weather.home','weather.thuis'];
const dailyWeather=weatherEntities.filter(e=>(Number(e.attributes?.supported_features)||0)&1);
const weatherPool=dailyWeather.length?dailyWeather:weatherEntities;
const weatherEntity=preferredWeather.map(id=>weatherPool.find(e=>e.entity_id===id)).find(Boolean)||weatherPool[0]||null;
const weatherId=weatherEntity?.entity_id;
const weatherNow=Date.now();
const weatherZone=whass?.config?.time_zone||Intl.DateTimeFormat().resolvedOptions().timeZone;
const dayParts=date=>{
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:weatherZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  return Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
};
const weatherDateKey=date=>{
  if(typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date))return date;
  const dt=new Date(date);
  if(!Number.isFinite(dt.getTime()))return '';
  const d=dayParts(dt);return d.year+'-'+d.month+'-'+d.day;
};
const weatherToday=dayParts(new Date(weatherNow));
const weatherHour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:weatherZone,hour:'2-digit',hourCycle:'h23'}).format(new Date(weatherNow)));
const weatherTomorrow=weatherHour>=18;
const weatherTargetDate=new Date(Date.UTC(Number(weatherToday.year),Number(weatherToday.month)-1,Number(weatherToday.day)+(weatherTomorrow?1:0)));
const weatherTargetKey=weatherTargetDate.toISOString().slice(0,10);
if(!this.__wpWeather41 || this.__wpWeather41.id!==weatherId)this.__wpWeather41={id:weatherId,items:[],next:0,loading:false,fetched:0};
const weatherCache=this.__wpWeather41;
// A read-only service call every 30 minutes at most, not each clock redraw.
// Failed requests retry after 10 minutes; old cache is not displayed indefinitely.
if(weatherId && typeof whass?.callWS==='function' && !weatherCache.loading && weatherNow>=weatherCache.next){
  weatherCache.loading=true;
  weatherCache.next=weatherNow+600000;
  Promise.resolve().then(()=>whass.callWS({
    type:'call_service',domain:'weather',service:'get_forecasts',
    service_data:{type:'daily'},target:{entity_id:weatherId},return_response:true
  })).then(result=>{
    const response=result?.response||result?.result?.response||result;
    const items=response?.[weatherId]?.forecast;
    if(Array.isArray(items)&&items.length){
      weatherCache.items=items;weatherCache.fetched=Date.now();weatherCache.next=Date.now()+1800000;
    }
  }).catch(()=>{}).finally(()=>{weatherCache.loading=false;});
}
// Hourly rain data is cached independently; daily forecast remains the fallback.
if(weatherId && typeof whass?.callWS==='function' && ((Number(weatherEntity?.attributes?.supported_features)||0)&2) && !weatherCache.hourlyLoading && weatherNow>=(weatherCache.hourlyNext||0)){
  weatherCache.hourlyLoading=true;weatherCache.hourlyNext=weatherNow+600000;
  Promise.resolve().then(()=>whass.callWS({
    type:'call_service',domain:'weather',service:'get_forecasts',
    service_data:{type:'hourly'},target:{entity_id:weatherId},return_response:true
  })).then(result=>{
    const response=result?.response||result?.result?.response||result;
    const items=response?.[weatherId]?.forecast;
    if(Array.isArray(items)&&items.length){weatherCache.hourlyItems=items;weatherCache.hourlyFetched=Date.now();weatherCache.hourlyNext=Date.now()+1800000;}
  }).catch(()=>{}).finally(()=>{weatherCache.hourlyLoading=false;});
}
const weatherFreshItems=weatherCache.fetched&&weatherNow-weatherCache.fetched<=21600000?weatherCache.items:[];
const weatherForecast=weatherFreshItems.find(item=>weatherDateKey(item.datetime)===weatherTargetKey && item.condition);
const weatherTomorrowKey=new Date(Date.UTC(Number(weatherToday.year),Number(weatherToday.month)-1,Number(weatherToday.day)+1)).toISOString().slice(0,10);
const weatherTomorrowForecast=weatherFreshItems.find(item=>weatherDateKey(item.datetime)===weatherTomorrowKey);
const forecastCelsius=value=>{
  if(value===null||value===undefined||value===''||!Number.isFinite(Number(value)))return null;
  const n=Number(value);
  return weatherEntity?.attributes?.temperature_unit==='°F'?(n-32)*5/9:n;
};
const weatherTomorrowHigh=forecastCelsius(weatherTomorrowForecast?.temperature);
const weatherTomorrowLow=forecastCelsius(weatherTomorrowForecast?.templow);
const weatherCondition=weatherForecast?.condition||weatherEntity?.state||'unknown';
const weatherLabel=weatherForecast?(weatherTomorrow?'Morgen':'Vandaag'):(weatherEntity?'Actueel':'Geen weerdata');
// Display the strongest predicted hourly rain on the selected day (mm/hour).
// If only a daily total is available, use separate thresholds for mm/day.
const precipitationMm=value=>{
  if(value===null||value===undefined||value===''||!Number.isFinite(Number(value))||Number(value)<0)return null;
  return Number(value)*(['in','inch','inches'].includes(String(weatherEntity?.attributes?.precipitation_unit||'mm').toLowerCase())?25.4:1);
};
const weatherHourlyItems=weatherCache.hourlyFetched&&weatherNow-weatherCache.hourlyFetched<=21600000?(weatherCache.hourlyItems||[]):[];
const weatherRainHours=weatherHourlyItems.filter(item=>weatherDateKey(item.datetime)===weatherTargetKey && (weatherTomorrow||new Date(item.datetime).getTime()>=weatherNow-3600000) && !['snowy','snowy-rainy','hail'].includes(item.condition)).map(item=>precipitationMm(item.precipitation)).filter(v=>v!==null);
const weatherMaxHour=weatherRainHours.length?Math.max(...weatherRainHours):null;
const weatherRainTotal=precipitationMm(weatherForecast?.precipitation);
const rainLevelFor=(amount,thresholds)=>amount===null?null:amount<=0?0:1+thresholds.filter(limit=>amount>=limit).length;
const weatherRainLevel=weatherMaxHour!==null&&(weatherMaxHour>0||weatherRainTotal===null||weatherRainTotal===0)
  ?rainLevelFor(weatherMaxHour,[.25,.75,2,5])
  :rainLevelFor(weatherRainTotal,[.5,2,5,12]);
const weatherIcon=(condition,x,y,rainLevel=null)=>{
  const c=String(condition||'unknown').toLowerCase();
  const defs=`<defs>
    <linearGradient id="wpCloud44" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="#f8fcff"/><stop offset=".35" stop-color="#d5e8f4"/><stop offset=".73" stop-color="#8ba9bf"/><stop offset="1" stop-color="#456480"/></linearGradient>
    <radialGradient id="wpSun44" cx="32%" cy="25%" r="80%"><stop stop-color="#fff5bb"/><stop offset=".38" stop-color="#ffe17b"/><stop offset=".74" stop-color="#f5a823"/><stop offset="1" stop-color="#c46c13"/></radialGradient>
    <linearGradient id="wpRay44" x2="0" y2="1"><stop stop-color="#fff2a1"/><stop offset="1" stop-color="#f7ad36"/></linearGradient>
    <linearGradient id="wpMoon44" x1="0%" y1="0%" x2="90%" y2="100%"><stop stop-color="#f2faff"/><stop offset=".45" stop-color="#d0e4f6"/><stop offset="1" stop-color="#6486a5"/></linearGradient>
    <linearGradient id="wpRain44" x1="0%" y1="0%" x2="85%" y2="100%"><stop stop-color="#c3f5ff"/><stop offset=".35" stop-color="#63c7ff"/><stop offset="1" stop-color="#1477c6"/></linearGradient>
    <radialGradient id="wpHail44" cx="29%" cy="22%" r="80%"><stop stop-color="#fff"/><stop offset=".45" stop-color="#cee8fa"/><stop offset="1" stop-color="#668ea8"/></radialGradient>
  </defs>`;
  const cloudShape='M8 26C3 26 1 23 1 18C1 13 5 10 10 11C11 4 18 2 23 7C28 4 34 8 34 14C41 15 42 25 34 26Z';
  const cloud=`<path d="${cloudShape}" transform="translate(0 2.2)" fill="#061525" opacity=".8"/><path d="${cloudShape}" fill="url(#wpCloud44)" stroke="#aac7df" stroke-width=".6"/><path d="M5 17Q6 11 11 13Q13 5 19 6Q22 6 24 9Q29 7 32 12" fill="none" stroke="#fff" stroke-opacity=".70" stroke-width="1.25" stroke-linecap="round"/>`;
  const level=rainLevel===null?(c==='pouring'?5:3):Math.max(0,Math.min(5,rainLevel));
  const dropSizes=[0,.57,.72,.90,1.07,1.23], dropScale=dropSizes[level];
  const rain=Array.from({length:level},(_,i)=>{
    const cx=level===1?20:5+i*30/(level-1), cy=29+(i%2)*.9;
    return `<g transform="translate(${cx} ${cy}) scale(${dropScale})"><path d="M0 0Q-3.5 5 -2.7 7.3Q0 11 2.7 7.3Q3.5 5 0 0Z" transform="translate(.6 .8)" fill="#06253b" opacity=".8"/><path d="M0 0Q-3.5 5 -2.7 7.3Q0 11 2.7 7.3Q3.5 5 0 0Z" fill="url(#wpRain44)" stroke="#a8e8ff" stroke-width=".35"/><path d="M-.7 2.8Q-2.1 5 -1.6 6" fill="none" stroke="#e0f7ff" stroke-width=".65" stroke-linecap="round" opacity=".82"/></g>`;
  }).join('');
  const snow=[8,20,32].map(cx=>`<g transform="translate(${cx} 34)" stroke-linecap="round" fill="none"><path d="M0 -4.5V4.5M-4 -2.2L4 2.2M-4 2.2L4 -2.2" stroke="#38617d" stroke-width="2.6" transform="translate(0 .8)"/><path d="M0 -4.5V4.5M-4 -2.2L4 2.2M-4 2.2L4 -2.2" stroke="#dff6ff" stroke-width="1.5"/></g>`).join('');
  const hail=[8,20,32].map(cx=>`<circle cx="${cx}" cy="35" r="3" fill="#061525" opacity=".7"/><circle cx="${cx}" cy="34" r="3" fill="url(#wpHail44)" stroke="#c7e9ff" stroke-width=".4"/>`).join('');
  let body='';
  if(c==='sunny'){
    const rays=Array.from({length:8},(_,i)=>`<path d="M20 2V7" transform="rotate(${i*45} 20 20)" stroke="url(#wpRay44)" stroke-width="2.2" stroke-linecap="round"/>`).join('');
    body=`<g filter="url(#pipeGlow)" opacity=".42">${rays}<circle cx="20" cy="20" r="11" fill="#ffb138"/></g>${rays}<circle cx="20" cy="21" r="11" fill="#a56315" opacity=".8"/><circle cx="20" cy="20" r="10.8" fill="url(#wpSun44)" stroke="#ffda75" stroke-width=".5"/><path d="M12 17Q15 11 21 11" fill="none" stroke="#fff4b7" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>`;
  }else if(c==='clear-night'){
    const shape='M27 3C11 1 3 12 7 26C11 37 31 37 35 23C21 28 12 15 27 3Z';
    body=`<path d="${shape}" transform="translate(1 1.6)" fill="#29435d"/><path d="${shape}" fill="url(#wpMoon44)" stroke="#d2eaff" stroke-width=".65"/><path d="M10 15Q13 6 22 5" fill="none" stroke="#fff" stroke-width="1.1" opacity=".75"/><path d="M32 2V10M28 6H36" stroke="#e6f4ff" stroke-width="1.4" stroke-linecap="round"/>`;
  }else if(c==='hail'){body=cloud+hail;}
  else if(c==='snowy'||c==='snowy-rainy'){body=cloud+snow;}
  else if(['rainy','pouring','lightning-rainy','lightning'].includes(c)){body=cloud+rain;}
  else if(rainLevel>0&&['cloudy','partlycloudy','fog','windy','windy-variant'].includes(c)){body=cloud+rain;}
  else if(['cloudy','partlycloudy','fog','windy','windy-variant','exceptional'].includes(c)){body=`<g transform="translate(0 5)">${cloud}</g>`;}
  else{body='<path d="M16 12Q16 6 22 6Q29 6 29 12Q29 16 22 19V23" stroke="#7995aa" fill="none" stroke-width="2"/><circle cx="22" cy="29" r="1.2" fill="#7995aa"/>';}
  return `<g transform="translate(${x} ${y}) scale(1.05)">${defs}${body}</g>`;
};
const headerStatusText=statusLabel.length>35?statusLabel.slice(0,32)+'…':statusLabel;
const temp = (x,y,v,id,hot=true,trend=null) => `<g>${historyHit(x-53,y-22,106,38,id)}<rect x="${x-49}" y="${y-22}" width="98" height="35" rx="8" fill="${hot?'#512c18':'#113650'}" stroke="${hot?'#ffc18a':'#6dcfff'}" stroke-width="1.5"/>${trendTriangle(x-41,y+1,trend,10)}${t(x+8,y+2,fmt(v)+' °C',17,'#fff',700)}</g>`;
// A narrow light core, with butt caps, stops before the metal fittings.
// A continuous visual temperature scale for the moving water, independent of flow direction.
const pipeTempStops=[[5,[24,82,255]],[15,[22,158,255]],[25,[22,197,245]],[30,[38,207,211]],[33,[72,205,158]],[35,[224,191,67]],[38,[255,146,38]],[45,[255,108,24]],[55,[246,73,28]],[65,[233,41,40]],[80,[211,32,55]]];
const pipeTempRGB=value=>{
  if(!Number.isFinite(value))return [115,139,155];
  if(value<=pipeTempStops[0][0])return pipeTempStops[0][1];
  for(let i=1;i<pipeTempStops.length;i++){
    const [low,a]=pipeTempStops[i-1],[high,b]=pipeTempStops[i];
    if(value<=high){const f=(value-low)/(high-low);return a.map((v,j)=>Math.round(v+(b[j]-v)*f));}
  }
  return pipeTempStops[pipeTempStops.length-1][1];
};
// Original control-centre styling: a thin illuminated liquid core
// and moving paired chevrons, oriented to the actual path tangent.
const flowGeometry=d=>{
  const tokens=d.match(/[MLHVQC]|-?\d+(?:\.\d+)?/g)||[];
  let i=0,x=0,y=0,sub=null;
  const parts=[],bends=[];
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
  const mark=(px,py)=>{minX=Math.min(minX,px);maxX=Math.max(maxX,px);minY=Math.min(minY,py);maxY=Math.max(maxY,py);};
  while(i<tokens.length){
    const c=tokens[i++],n={M:2,L:2,H:1,V:1,Q:4,C:6}[c];
    if(!n)break;
    const v=tokens.slice(i,i+n).map(Number);i+=n;
    if(c==='M'){
      x=v[0];y=v[1];mark(x,y);sub={d:'M'+x+' '+y,length:0};parts.push(sub);continue;
    }
    if(!sub)continue;
    const sx=x,sy=y;
    if(c==='H'){x=v[0];sub.length+=Math.hypot(x-sx,y-sy);}
    else if(c==='V'){y=v[0];sub.length+=Math.hypot(x-sx,y-sy);}
    else if(c==='L'){x=v[0];y=v[1];sub.length+=Math.hypot(x-sx,y-sy);}
    else {
      x=v[n-2];y=v[n-1];
      bends.push('M'+sx+' '+sy+' '+c+v.join(' '));
      for(let j=0;j<n-2;j+=2)mark(v[j],v[j+1]);
      let lx=sx,ly=sy;
      for(let j=1;j<=24;j++){
        const t=j/24,u=1-t;
        const px=c==='Q'?u*u*sx+2*u*t*v[0]+t*t*x:u*u*u*sx+3*u*u*t*v[0]+3*u*t*t*v[2]+t*t*t*x;
        const py=c==='Q'?u*u*sy+2*u*t*v[1]+t*t*y:u*u*u*sy+3*u*u*t*v[1]+3*u*t*t*v[3]+t*t*t*y;
        sub.length+=Math.hypot(px-lx,py-ly);lx=px;ly=py;
      }
    }
    mark(x,y);sub.d+=' '+c+v.join(' ');
  }
  return {parts,bends,bounds:`x="${minX-9}" y="${minY-9}" width="${maxX-minX+18}" height="${maxY-minY+18}"`};
};
// Chevrons have a crisp white centre and a softly glowing coloured halo,
// separated by roughly the spacing used in the original illustration.
const brightFlowArrows=[],glossyPipeLayers=[];
const flowChevrons=(geometry,id,fraction=1,reverse=false,scale=1,tint='#b9eeff',distanceOffset=0)=>{
  // One common flow velocity and one fixed spacing. Short connectors
  // show only the passing arrow, then stay empty until the next arrives.
  const now=Date.now()/1000, speed=64, arrowGap=164;
  let travelled=distanceOffset;
  return geometry.parts.map(part=>{
    const length=part.length;
    if(length<4)return '';
    const count=Math.max(1,Math.ceil(length/arrowGap));
    const duration=count*arrowGap/speed, moving=length/speed;
    const visible=Math.min(1,moving/duration),travelTime=visible.toFixed(7);
    const hasPause=visible<.999999;
    const shift=travelled/speed;travelled+=length;
    return Array.from({length:count},(_,i)=>{
      const phase=((now+i*arrowGap/speed-shift)%duration+duration)%duration;
      const timing=`dur="${duration.toFixed(7)}s" begin="-${phase.toFixed(7)}s" repeatCount="indefinite"`;
      const rotation=reverse?'auto-reverse':'auto';
      const motion=hasPause
        ?`keyPoints="${reverse?'1;0;0':'0;1;1'}" keyTimes="0;${travelTime};1" calcMode="linear" rotate="${rotation}"`
        :`keyPoints="${reverse?'1;0':'0;1'}" keyTimes="0;1" calcMode="linear" rotate="${rotation}"`;
      return `<g pointer-events="none">
        <animateMotion path="${part.d}" ${timing} ${motion}/>
        ${hasPause?`<animate attributeName="opacity" ${timing} values="1;0;0" keyTimes="0;${travelTime};1" calcMode="discrete"/>`:''}
        <g transform="scale(${scale})" fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d="M-8 -3.8 L-3.1 0 L-8 3.8 M.2 -3.8 L5.1 0 L.2 3.8" stroke="#ffffff" stroke-width="2.7" opacity=".28" filter="url(#${id}ArrowGlow)"/>
          <path d="M-8 -3.8 L-3.1 0 L-8 3.8 M.2 -3.8 L5.1 0 L.2 3.8" stroke="#ffffff" stroke-width="1.85" opacity="1"/>
        </g>
      </g>`;
    }).join('');
  }).join('');
};
// A polished cylindrical profile: broad coloured body, shaded underside,
// upper-left specular streak and a soft, narrowly clipped environmental glow.
const fittingMaskPath=d=>{
  const v=(d.match(/-?\d+(?:\.\d+)?/g)||[]).map(Number);
  if(v.length!==6)return d;
  const [sx,sy,cx,cy,ex,ey]=v;
  const l0=Math.hypot(cx-sx,cy-sy)||1,l1=Math.hypot(ex-cx,ey-cy)||1,k=6.2;
  const x0=sx-k*(cx-sx)/l0,y0=sy-k*(cy-sy)/l0,x1=ex+k*(ex-cx)/l1,y1=ey+k*(ey-cy)/l1;
  return `M${x0} ${y0} L${sx} ${sy} Q${cx} ${cy} ${ex} ${ey} L${x1} ${y1}`;
};
const flowPath=(d,active,temperature,reverse=false,fraction=1)=>{
  const rgb=pipeTempRGB(temperature),shade=(scale,white=0)=>'rgb('+rgb.map(v=>Math.round(clamp(v*scale+(255-v)*white,0,255))).join(',')+')';
  const id='flow70_'+Array.from(d).reduce((h,c)=>(Math.imul(h,31)+c.charCodeAt(0))>>>0,2166136261).toString(36);
  const geo=flowGeometry(d),bounds=geo.bounds;
  const exclusion=geo.bends.map(b=>`<path d="${fittingMaskPath(b)}" stroke="black" stroke-width="18" stroke-linecap="butt" fill="none"/>`).join('');
  const mask=(suffix,width)=>`<mask id="${id}${suffix}" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" ${bounds}><path d="${d}" stroke="white" stroke-width="${width}" fill="none" stroke-linecap="butt" stroke-linejoin="round"/>${exclusion}</mask>`;
  if(active){
    brightFlowArrows.push(`<g pointer-events="none" fill="none" mask="url(#${id}ArrowMask)">${flowChevrons(geo,id,fraction,reverse,1,shade(1,.53))}</g>`);
    glossyPipeLayers.push(`<g pointer-events="none" fill="none" stroke-linecap="butt" stroke-linejoin="round">
      <g mask="url(#${id}HaloMask)"><path d="${d}" stroke="${shade(1)}" stroke-width="8" opacity=".64" filter="url(#${id}CoreGlow)"/></g>
      <g mask="url(#${id}Mask)">
        <path d="${d}" stroke="${shade(.44)}" stroke-width="9.1"/>
        <path d="${d}" stroke="${shade(1)}" stroke-width="6.8" transform="translate(-.25 -.45)"/>
        <path d="${d}" stroke="${shade(1,.34)}" stroke-width="3.8" transform="translate(-.65 -1.1)"/>
        <path d="${d}" stroke="${shade(1,.86)}" stroke-width="1.15" transform="translate(-1.4 -2.0)"/>
        <path d="${d}" stroke="${shade(.75)}" stroke-width=".95" opacity=".8" transform="translate(.8 2.9)"/>
      </g>
    </g>`);
  }
  return `<g pointer-events="none" fill="none" stroke-linecap="butt" stroke-linejoin="round">
    <defs>
      ${mask('Mask',9.2)}${mask('ArrowMask',10.8)}${mask('HaloMask',13)}
      <filter id="${id}ArrowGlow" filterUnits="userSpaceOnUse" x="-16" y="-12" width="32" height="24"><feGaussianBlur stdDeviation=".65"/></filter>
      <filter id="${id}CoreGlow" filterUnits="userSpaceOnUse" ${bounds}><feGaussianBlur stdDeviation="2.1"/></filter>
    </defs>
    ${active?'':`<g mask="url(#${id}Mask)"><path d="${d}" stroke="#dea77d" stroke-width="1.25" opacity=".56" transform="translate(-1.55 -2.05)"/><path d="${d}" stroke="#472718" stroke-width="1.1" opacity=".75" transform="translate(1 2.8)"/></g>`}
  </g>`;
};
// The entire floor circuit is a single continuous path. Gradient positions
// are precomputed from travelled arc length, not from screen X/Y coordinates.
const floorWaterRoute="M521.49 345.56 L361.11 406.48 C349.09 411.05 370.07 419.33 381.83 414.87 L538.53 355.35 C550.28 350.88 567.05 357.24 555.57 361.94 L402.54 424.70 C391.06 429.41 412.05 439.49 423.25 434.54 L572.61 368.54 C583.82 363.59 600.58 369.94 589.65 375.13 L443.97 444.37 C433.04 449.57 454.03 459.64 464.68 454.21 L606.70 381.73 C617.35 376.29 634.11 382.64 623.74 388.32 L485.39 464.04 Q477 468.66 485 473 L494 479 Q500 483 500 491 L500 502 Q500 509 507 512";
const floorWaterSegments=[["M521.49 345.56 L361.11 406.48",521.49,345.56,361.11,406.48,0.0,0.123646],["M361.11 406.48 C349.09 411.05 370.07 419.33 381.83 414.87",361.11,406.48,381.83,414.87,0.123646,0.146542],["M381.83 414.87 L538.53 355.35",381.83,414.87,538.53,355.35,0.146542,0.267351],["M538.53 355.35 C550.28 350.88 567.05 357.24 555.57 361.94",538.53,355.35,555.57,361.94,0.267351,0.287659],["M555.57 361.94 L402.54 424.7",555.57,361.94,402.54,424.7,0.287659,0.406865],["M402.54 424.7 C391.06 429.41 412.05 439.49 423.25 434.54",402.54,424.7,423.25,434.54,0.406865,0.42999],["M423.25 434.54 L572.61 368.54",423.25,434.54,572.61,368.54,0.42999,0.547677],["M572.61 368.54 C583.82 363.59 600.58 369.94 589.65 375.13",572.61,368.54,589.65,375.13,0.547677,0.567816],["M589.65 375.13 L443.97 444.37",589.65,375.13,443.97,444.37,0.567816,0.684065],["M443.97 444.37 C433.04 449.57 454.03 459.64 464.68 454.21",443.97,444.37,464.68,454.21,0.684065,0.70705],["M464.68 454.21 L606.7 381.73",464.68,454.21,606.7,381.73,0.70705,0.821965],["M606.7 381.73 C617.35 376.29 634.11 382.64 623.74 388.32",606.7,381.73,623.74,388.32,0.821965,0.841959],["M623.74 388.32 L485.39 464.04",623.74,388.32,485.39,464.04,0.841959,0.955627],["M485.39 464.04 Q477 468.66 485 473",485.39,464.04,485.0,473.0,0.955627,0.964769],["M485 473 L494 479",485.0,473.0,494.0,479.0,0.964769,0.972565],["M494 479 Q500 483 500 491",494.0,479.0,500.0,491.0,0.972565,0.982675],["M500 491 L500 502",500.0,491.0,500.0,502.0,0.982675,0.990603],["M500 502 Q500 509 507 512",500.0,502.0,507.0,512.0,0.990603,1.0]];
// Use the same tapered, tinted pulse layers as flowPath. Keep each
// layer separate: merging the pulse masks first makes the highlights
// look like long white stripes instead of softly lit droplets.
const floorWaterFlow=(active,supply,ret)=>{
  if(!active)return `<g pointer-events="none" fill="none" stroke-linecap="round"><path d="${floorWaterRoute}" stroke="#ffd0a1" opacity=".55" stroke-width="1.05" transform="translate(-.7 -1.35)"/></g>`;
  const from=Number.isFinite(supply)?supply:(Number.isFinite(ret)?ret:null);
  const to=Number.isFinite(ret)?ret:from;
  // Spread the colour change along the full circuit by colour distance,
  // without introducing hues outside the existing temperature palette.
  // This avoids long nearly solid-colour runs at either end.
  const inletRGB=pipeTempRGB(from),outletRGB=pipeTempRGB(to);
  const waypoints=[inletRGB];
  if(Number.isFinite(from)&&Number.isFinite(to)&&from!==to){
    const between=pipeTempStops.filter(([t])=>t>Math.min(from,to)&&t<Math.max(from,to));
    if(from>to)between.reverse();
    between.forEach(([,rgb])=>waypoints.push(rgb));
  }
  waypoints.push(outletRGB);
  const distances=[0];
  for(let i=1;i<waypoints.length;i++){
    const a=waypoints[i-1],b=waypoints[i];
    distances.push(distances[i-1]+Math.hypot(...b.map((v,j)=>v-a[j])));
  }
  const total=distances[distances.length-1];
  const colorAt=position=>{
    const f=clamp(position,0,1);
    let rgb=inletRGB;
    if(f===1)rgb=outletRGB;
    else if(total>0&&f>0){
      const d=f*total;
      for(let i=1;i<waypoints.length;i++)if(d<=distances[i]&&distances[i]>distances[i-1]){
        const z=(d-distances[i-1])/(distances[i]-distances[i-1]);
        rgb=waypoints[i-1].map((v,j)=>Math.round(v+(waypoints[i][j]-v)*z));break;
      }
    }
    return 'rgb('+rgb.join(',')+')';
  };
  const gradient=(seg,i)=>{
    const [d,x1,y1,x2,y2,lo,hi]=seg;
    return `<linearGradient id="wpFloor62G${i}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${[0,.25,.5,.75,1].map(f=>`<stop offset="${f}" stop-color="${colorAt(lo+(hi-lo)*f)}"/>`).join('')}</linearGradient>`;
  };
  const id='wpFloor66',geo=flowGeometry(floorWaterRoute),bounds=geo.bounds;
  const fScale=.82;
  brightFlowArrows.push(`<g pointer-events="none" fill="none" mask="url(#${id}ArrowMask)">${flowChevrons(geo,id,1,false,.82,'#e1f8ff',235.34)}</g>`);
  const layers=[
    {id:'rim',width:8.6,scale:.44,white:0,opacity:1,dx:0,dy:0},
    {id:'body',width:6.8,scale:1,white:0,opacity:1,dx:-.25,dy:-.45},
    {id:'glow',width:3.8,scale:1,white:.34,opacity:1,dx:-.65,dy:-1.1},
    {id:'core',width:1.15,scale:1,white:.86,opacity:1,dx:-1.4,dy:-2},
    {id:'bottom',width:.95,scale:.75,white:0,opacity:.8,dx:.8,dy:2.9}
  ];
  const definition=layer=>{
    const {id:lid,width,scale,white,dx,dy}=layer;
    const channel=name=>`<feFunc${name} type="linear" slope="${scale-white}" intercept="${white}"/>`;
    return `<mask id="${id}M${lid}" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" ${bounds}><path d="${floorWaterRoute}" transform="translate(${dx*fScale} ${dy*fScale})" fill="none" stroke="white" stroke-width="${width*fScale}" stroke-linecap="butt" stroke-linejoin="round"/></mask>
    <filter id="${id}F${lid}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB" ${bounds}><feComponentTransfer>${channel('R')}${channel('G')}${channel('B')}<feFuncA type="identity"/></feComponentTransfer></filter>`;
  };
  const draw=layer=>`<use href="#${id}Colors" xlink:href="#${id}Colors" mask="url(#${id}M${layer.id})" filter="url(#${id}F${layer.id})" opacity="${layer.opacity}"/>`;
  glossyPipeLayers.push(`<g pointer-events="none" mask="url(#${id}Mask)">${layers.map(draw).join('')}</g>`);
  return `<g pointer-events="none">
    <defs>
      ${floorWaterSegments.map(gradient).join('')}
      <g id="${id}Colors" fill="none" stroke-linecap="round" stroke-linejoin="round">${floorWaterSegments.map(([d],i)=>`<path d="${d}" stroke="url(#wpFloor62G${i})" stroke-width="10"/>`).join('')}</g>
      <mask id="${id}Mask" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" ${bounds}><path d="${floorWaterRoute}" stroke="white" stroke-width="${9.2*fScale}" fill="none" stroke-linecap="butt" stroke-linejoin="round"/></mask>
      <mask id="${id}ArrowMask" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" ${bounds}><path d="${floorWaterRoute}" stroke="white" stroke-width="${10.8*fScale}" fill="none" stroke-linecap="butt" stroke-linejoin="round"/></mask>
      <filter id="${id}ArrowGlow" filterUnits="userSpaceOnUse" x="-16" y="-12" width="32" height="24"><feGaussianBlur stdDeviation=".65"/></filter>
      <filter id="${id}CoreGlow" filterUnits="userSpaceOnUse" ${bounds}><feGaussianBlur stdDeviation="1.15"/></filter>
      ${layers.map(definition).join('')}
    </defs>
  </g>`;
};
// At 100% only the hot buffer branch flows; below 100% the return
// bypass opens, and at 0% only the bypass recirculates. No pump = no flow.
const mixHotShare=mixPercent===null?null:clamp(mixPercent/100,0,1);
const mixBypassShare=mixHotShare===null?null:1-mixHotShare;
const mixHotFlow=floorPump&&mixHotShare!==null&&mixHotShare>0;
const mixBypassFlow=floorPump&&mixBypassShare!==null&&mixBypassShare>0;
// Interpolate continuously: adjacent temperatures never share a flat colour.
// Transparent, internally lit water: measured temperatures determine the hue.
const thermalStops = [[10,[2,34,106]],[20,[1,80,170]],[29,[2,91,191]],[31,[10,145,221]],[33,[46,134,141]],[35,[175,110,24]],[38,[205,80,5]],[45,[218,87,1]],[57,[207,72,1]],[66,[179,38,2]],[75,[128,18,3]]];
// A separate high-temperature palette for the domestic hot water boiler.
const boilerThermalStops = [...thermalStops.filter(([t])=>t<=57),[60,[184,47,5]],[63,[151,25,9]],[65,[112,12,16]],[68,[96,8,13]],[75,[70,5,10]]];
const tankRGB = (v,palette=thermalStops)=>{
  if(v===null || !Number.isFinite(v)) return [56,72,87];
  if(v<=palette[0][0]) return palette[0][1];
  for(let i=1;i<palette.length;i++){const [lo,a]=palette[i-1],[hi,b]=palette[i];if(v<=hi){const f=(v-lo)/(hi-lo);return a.map((n,j)=>Math.round(n+(b[j]-n)*f));}}
  return palette[palette.length-1][1];
};
const liquidTone = (v,level=1,palette=thermalStops)=>'rgb('+tankRGB(v,palette).map(n=>Math.max(0,Math.min(255,Math.round(n*level)))).join(',')+')';
// Rounded window traced against the appliance illustration. All reflections
// and thermoclines are clipped inside the glass, never onto the steel rim.
const swatch = (x,y,w,h,id,values)=>{
  const opening=id==='boilerGlass'?'M148.5 263 Q148.5 251 162 250 Q208 247 254 250 Q268 251 268 263 L268 489 Q268 501 254 502 Q208 505 162 502 Q148.5 501 148.5 489 Z':'M1010.5 282 Q1010.5 266 1027 265 Q1085 260 1143 265 Q1159.5 266 1159.5 282 L1159.5 516 Q1159.5 531 1143 532 Q1085 537 1027 532 Q1010.5 531 1010.5 516 Z';
  const n=values.length;
  const palette=id==='boilerGlass'?boilerThermalStops:thermalStops;
  // One continuous temperature profile, anchored at the displayed sensor heights.
  const positions=n===2?[.16,.77]:[.16,.51,.85];
  const valid=values.map((v,i)=>({v,p:positions[i]})).filter(a=>Number.isFinite(a.v));
  const temperatureAt=p=>{
    if(!valid.length)return null;
    if(p<=valid[0].p)return valid[0].v;
    for(let i=1;i<valid.length;i++){
      const lo=valid[i-1],hi=valid[i];
      if(p<=hi.p)return lo.v+(hi.v-lo.v)*(p-lo.p)/(hi.p-lo.p);
    }
    return valid[valid.length-1].v;
  };
  const layers=Array.from({length:81},(_,i)=>{
    const p=i/80,v=temperatureAt(p);
    const light=.94+.13*Math.sin(Math.PI*p);
    return `<stop offset="${(p*100).toFixed(2)}%" stop-color="${liquidTone(v,light,palette)}"/>`;
  }).join('');
  // Gentle irregular caustics across the liquid, not at sensor boundaries.
  const seams=[.23,.43,.64,.82].map((p,i)=>{
    const yy=y+h*p, color=temperatureAt(p);
    const c=liquidTone(color,1.35,palette);
    return `<defs><radialGradient id="${id}WaterLight${i}"><stop stop-color="${c}" stop-opacity=".18"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient></defs>
      <ellipse cx="${x+w*(i%2?.61:.4)}" cy="${yy}" rx="${w*.56}" ry="${h*.092}" fill="url(#${id}WaterLight${i})"/>
      <path d="M${x+w*.15} ${yy+3} Q${x+w*.37} ${yy-1} ${x+w*.55} ${yy+2} T${x+w*.84} ${yy}" stroke="#fff1d2" stroke-width=".7" opacity=".13" stroke-linecap="round" fill="none"/>`;
  }).join('');
  const rings=Array.from({length:9},(_,i)=>{const yy=y+h*(i+1)/10;return `<path d="M${x} ${yy} Q${x+w/2} ${yy+5} ${x+w} ${yy}" stroke="#e9b873" stroke-width=".6" opacity=".14" fill="none"/>`;}).join('');
  const particles=Array.from({length:52},(_,i)=>{const px=x+8+((i*37.31)%(w-16));const py=y+10+((i*53.71)%(h-20));return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${i%7===0?.85:.35}" fill="#ffdfa1" opacity="${i%7===0?.34:.12}"/>`;}).join('');
  return `<defs><clipPath id="${id}Clip"><path d="${opening}"/></clipPath>
  <linearGradient id="${id}Liquid" x1="0%" y1="0%" x2="0%" y2="100%">${layers}</linearGradient>
  <linearGradient id="${id}Cylinder"><stop stop-color="#020810" stop-opacity=".85"/><stop offset=".07" stop-color="#0b0805" stop-opacity=".56"/><stop offset=".14" stop-color="#ffe4b2" stop-opacity=".21"/><stop offset=".25" stop-color="#120c06" stop-opacity=".05"/><stop offset=".75" stop-color="#080c12" stop-opacity=".14"/><stop offset=".91" stop-color="#ffdba4" stop-opacity=".16"/><stop offset="1" stop-color="#020814" stop-opacity=".82"/></linearGradient>
  <linearGradient id="${id}Depth" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="#040409" stop-opacity=".57"/><stop offset=".13" stop-color="#060409" stop-opacity=".13"/><stop offset=".33" stop-color="#000000" stop-opacity="0"/><stop offset=".86" stop-color="#000000" stop-opacity="0"/><stop offset="1" stop-color="#020713" stop-opacity=".66"/></linearGradient>
  <linearGradient id="${id}GlassRef"><stop stop-color="#ffffff" stop-opacity="0"/><stop offset=".12" stop-color="#fff5df" stop-opacity=".27"/><stop offset=".17" stop-color="#fff5df" stop-opacity=".07"/><stop offset=".27" stop-color="#ffffff" stop-opacity="0"/><stop offset=".81" stop-color="#ffffff" stop-opacity="0"/><stop offset=".91" stop-color="#c5e5ff" stop-opacity=".14"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
  </defs><g clip-path="url(#${id}Clip)"><rect x="${x-4}" y="${y-4}" width="${w+8}" height="${h+12}" fill="url(#${id}Liquid)"/>${rings}${particles}${seams}
  <rect x="${x-4}" y="${y-4}" width="${w+8}" height="${h+12}" fill="url(#${id}Cylinder)"/><rect x="${x-4}" y="${y-4}" width="${w+8}" height="${h+12}" fill="url(#${id}Depth)"/><rect x="${x-4}" y="${y-4}" width="${w+8}" height="${h+12}" fill="url(#${id}GlassRef)"/>
  <path d="M${x+4} ${y+h-7} Q${x+w/2} ${y+h+7} ${x+w-4} ${y+h-7}" stroke="${values[n-1]!==null&&values[n-1]<34?'#2bbaff':'#f4af53'}" stroke-width="2.1" opacity=".73" fill="none"/>
  <path d="M${x+7} ${y+15}V${y+h-19}" stroke="#fff1d2" stroke-width="1.2" stroke-linecap="round" opacity=".29"/></g><path d="${opening}" fill="none" stroke="#a8c0cb" stroke-opacity=".35" stroke-width="1"/>`;
};
// The buffer has its own illuminated glass cylinder. Its measured
// temperatures remain the colour source; internal lights reveal the
// continuous thermocline without creating discrete coloured boxes.
const illuminatedTankSwatch=(x,y,w,h,values)=>{
  const isBoiler=values.length===2;
  const id=isBoiler?'boiler65':'buffer63',opening=isBoiler?'M148.5 263 Q148.5 251 162 250 Q208 247 254 250 Q268 251 268 263 L268 489 Q268 501 254 502 Q208 505 162 502 Q148.5 501 148.5 489 Z':'M1010.5 282 Q1010.5 266 1027 265 Q1085 260 1143 265 Q1159.5 266 1159.5 282 L1159.5 516 Q1159.5 531 1143 532 Q1085 537 1027 532 Q1010.5 531 1010.5 516 Z';
  const palette=isBoiler?boilerThermalStops:[[5,[3,25,81]],[20,[5,60,150]],[29,[4,65,161]],[31,[7,126,207]],[33,[72,151,151]],[35,[200,135,40]],[37.5,[241,112,13]],[40,[225,78,8]],[45,[210,65,6]],[55,[188,40,9]],[65,[124,15,12]],[80,[75,8,10]]];
  const positions=isBoiler?[.16,.77]:[.16,.51,.85];
  const sensors=values.map((v,i)=>({v,p:positions[i]})).filter(a=>Number.isFinite(a.v));
  const tempAt=p=>{
    if(!sensors.length)return null;
    if(p<=sensors[0].p)return sensors[0].v;
    for(let i=1;i<sensors.length;i++){
      const a=sensors[i-1],b=sensors[i];
      if(p<=b.p)return a.v+(b.v-a.v)*(p-a.p)/(b.p-a.p);
    }
    return sensors[sensors.length-1].v;
  };
  const tone=(p,scale=1,white=0)=>{
    const rgb=tankRGB(tempAt(p),palette);
    return 'rgb('+rgb.map(v=>Math.round(clamp(v*scale+(255-v)*white,0,255))).join(',')+')';
  };
  const levels=[[0,.20],[.065,.39],[.17,.72],[.32,1.04],[.46,1.14],[.59,.93],[.75,.95],[.90,.92],[1,.51]];
  const brightness=p=>{
    for(let i=1;i<levels.length;i++)if(p<=levels[i][0]){
      const [a,la]=levels[i-1],[b,lb]=levels[i];return la+(lb-la)*(p-a)/(b-a);
    }return levels[levels.length-1][1];
  };
  const liquid=Array.from({length:101},(_,i)=>{const p=i/100;return `<stop offset="${p}" stop-color="${tone(p,brightness(p))}"/>`;}).join('');
  const causticPositions=[.23,.33,.49,.70,.86];
  const caustics=causticPositions.map((p,i)=>{
    const yy=y+h*p,light=tone(p,1.04,.42),dark=tone(p,.66),cx=x+w*(i%2?.54:.45);
    return `<defs><radialGradient id="${id}halo${i}"><stop stop-color="${light}" stop-opacity=".45"/><stop offset=".38" stop-color="${light}" stop-opacity=".13"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}line${i}"><stop stop-color="${light}" stop-opacity=".05"/><stop offset=".23" stop-color="${light}" stop-opacity=".45"/><stop offset=".68" stop-color="${light}" stop-opacity=".29"/><stop offset="1" stop-color="${light}" stop-opacity=".07"/></linearGradient></defs>
      <ellipse cx="${cx}" cy="${yy}" rx="${w*.58}" ry="${h*.083}" fill="url(#${id}halo${i})"/>
      <path d="M${x+4} ${yy-1} Q${x+w*.48} ${yy+4.4} ${x+w-4} ${yy-1}" stroke="${dark}" stroke-width="2.1" opacity=".17" fill="none"/>
      <path d="M${x+4} ${yy-2} Q${x+w*.48} ${yy+2.7} ${x+w-4} ${yy-2}" stroke="url(#${id}line${i})" stroke-width=".87" fill="none" stroke-linecap="round"/>
      <path d="M${x+w*.16} ${yy+2} Q${x+w*.34} ${yy-1} ${x+w*.48} ${yy+2} T${x+w*.83} ${yy+2}" stroke="${light}" stroke-width=".58" opacity=".24" fill="none"/>
      `;
  }).join('');
  // Fine highlights on the curved inner glass, subtly trembling specks
  // of light in the water; no separate solid colour compartments.
  const now=Date.now()/1000;
  const sparks=Array.from({length:56},(_,i)=>{
    const p=(.07+(i*0.1731)% .86),px=x+9+((i*37.31)%(w-18)),phase=i*.71+now*.36;
    const py=y+h*p+Math.sin(phase)*2.1;
    const op=(i%8===0?.34:.12)*(.65+.35*Math.sin(phase+1.6));
    return `<circle cx="${(px+Math.cos(phase)*.7).toFixed(2)}" cy="${py.toFixed(2)}" r="${i%8===0?.95:.43}" fill="${tone(p,1,.65)}" opacity="${Math.max(.05,op).toFixed(2)}"/>`;
  }).join('');
  // Glass reflection columns are lit by the water behind them. They
  // taper near top/bottom and cross the curved light waves.
  const mirrorStops=[[0,.05],[.08,.24],[.24,.56],[.33,.96],[.44,.55],[.58,.36],[.7,.74],[.85,.57],[1,.10]];
  const mirrorLight=mirrorStops.map(([p,op])=>`<stop offset="${p}" stop-color="${tone(p,1.10,.56)}" stop-opacity="${op}"/>`).join('');
  const mirrorColumns=[.19,.67,.87].map((p,i)=>{
    const xx=x+w*p,bend=i===0?-2.5:i===2?2.3:1.2;
    const d=`M${xx} ${y+10} Q${xx+bend} ${y+h*.52} ${xx} ${y+h-9}`;
    const strength=i===0?1:i===1?.71:.62;
    return `<g fill="none" stroke="url(#${id}MirrorV)" stroke-linecap="round">
      <path d="${d}" stroke-width="9.5" opacity="${.64*strength}" filter="url(#${id}MirrorSoft)"/>
      <path d="${d}" stroke-width="3.1" opacity="${.70*strength}"/>
      <path d="${d}" stroke-width="1.0" opacity="${.54*strength}"/>
    </g>`;
  }).join('');
  const mirrorBands=[.34,.70].map((p,i)=>{
    const yy=y+h*p,bright=tone(p,1.1,.65),d=`M${x+4} ${yy-1} Q${x+w*.48} ${yy+3} ${x+w-5} ${yy-1}`;
    return `<defs>
      <linearGradient id="${id}MirrorBand${i}"><stop stop-color="${bright}" stop-opacity="0"/><stop offset=".13" stop-color="${bright}" stop-opacity=".55"/><stop offset=".21" stop-color="${bright}" stop-opacity=".95"/><stop offset=".45" stop-color="${bright}" stop-opacity=".57"/><stop offset=".67" stop-color="${bright}" stop-opacity=".87"/><stop offset=".88" stop-color="${bright}" stop-opacity=".38"/><stop offset="1" stop-color="${bright}" stop-opacity="0"/></linearGradient>
      <radialGradient id="${id}MirrorSpark${i}"><stop stop-color="${bright}" stop-opacity=".92"/><stop offset=".22" stop-color="${bright}" stop-opacity=".49"/><stop offset=".62" stop-color="${bright}" stop-opacity=".11"/><stop offset="1" stop-color="${bright}" stop-opacity="0"/></radialGradient>
    </defs>
    <path d="${d}" stroke="url(#${id}MirrorBand${i})" stroke-width="9.5" fill="none" opacity=".53" filter="url(#${id}MirrorSoft)"/>
    <path d="${d}" stroke="url(#${id}MirrorBand${i})" stroke-width="1.4" fill="none" opacity=".79"/>
    ${[.19,.67].map((z,j)=>`<ellipse cx="${x+w*z}" cy="${yy+.6}" rx="${j===0?13:10}" ry="${j===0?9:7}" fill="url(#${id}MirrorSpark${i})" opacity="${j===0?.81:.59}"/>`).join('')}
    `;
  }).join('');
  const bottom=tone(.99,1.26,.15);
  const beam=Array.from({length:11},(_,i)=>{const p=i/10;return `<stop offset="${p}" stop-color="${tone(p,1.15,.22)}" stop-opacity="${.28+.5*Math.sin(Math.PI*p)}"/>`;}).join('');
  return `<defs>
    <clipPath id="${id}Clip"><path d="${opening}"/></clipPath>
    <linearGradient id="${id}Water" x1="0%" y1="0%" x2="0%" y2="100%">${liquid}</linearGradient>
    <linearGradient id="${id}Cylinder" x1="0%" y1="0%" x2="100%" y2="0%"><stop stop-color="#000711" stop-opacity=".84"/><stop offset=".055" stop-color="#080907" stop-opacity=".68"/><stop offset=".13" stop-color="#080907" stop-opacity=".23"/><stop offset=".20" stop-color="#ffefd0" stop-opacity=".14"/><stop offset=".32" stop-color="#100a05" stop-opacity=".06"/><stop offset=".70" stop-color="#000000" stop-opacity="0"/><stop offset=".86" stop-color="#f8e6d3" stop-opacity=".10"/><stop offset=".94" stop-color="#080c13" stop-opacity=".57"/><stop offset="1" stop-color="#020710" stop-opacity=".88"/></linearGradient>
    <linearGradient id="${id}GlassRef" x1="0%" y1="0%" x2="100%" y2="0%"><stop stop-color="#fff5df" stop-opacity="0"/><stop offset=".075" stop-color="#fff0df" stop-opacity=".10"/><stop offset=".102" stop-color="#fff2db" stop-opacity=".43"/><stop offset=".126" stop-color="#fff0df" stop-opacity=".16"/><stop offset=".19" stop-color="#ffffff" stop-opacity="0"/><stop offset=".82" stop-color="#ffffff" stop-opacity="0"/><stop offset=".90" stop-color="#d5f1ff" stop-opacity=".20"/><stop offset=".92" stop-color="#d5f1ff" stop-opacity=".30"/><stop offset=".95" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
    <radialGradient id="${id}Depth" cx="50%" cy="48%" r="64%"><stop stop-color="#000" stop-opacity="0"/><stop offset=".75" stop-color="#120704" stop-opacity=".05"/><stop offset="1" stop-color="#020711" stop-opacity=".32"/></radialGradient>
    <linearGradient id="${id}MirrorV" x1="0%" y1="0%" x2="0%" y2="100%">${mirrorLight}</linearGradient>
    <filter id="${id}MirrorSoft" filterUnits="userSpaceOnUse" x="${x-9.5}" y="${y-11}" width="${w+19}" height="${h+24}"><feGaussianBlur stdDeviation="3.1"/></filter>
    <linearGradient id="${id}Beam" x1="0%" y1="0%" x2="0%" y2="100%">${beam}</linearGradient>
    <radialGradient id="${id}Foot"><stop stop-color="${bottom}" stop-opacity=".62"/><stop offset=".6" stop-color="${bottom}" stop-opacity=".21"/><stop offset="1" stop-color="${bottom}" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}FloorLine"><stop stop-color="${bottom}" stop-opacity=".22"/><stop offset=".2" stop-color="${bottom}" stop-opacity=".94"/><stop offset=".72" stop-color="${bottom}" stop-opacity=".66"/><stop offset="1" stop-color="${bottom}" stop-opacity=".16"/></linearGradient>
  </defs>
  <g clip-path="url(#${id}Clip)">
    <rect x="${x-4}" y="${y-4}" width="${w+8}" height="${h+12}" fill="url(#${id}Water)"/>
    ${caustics}${sparks}
    <rect x="${x-4}" y="${y-4}" width="${w+8}" height="${h+12}" fill="url(#${id}Cylinder)"/>
    <rect x="${x-4}" y="${y-4}" width="${w+8}" height="${h+12}" fill="url(#${id}Depth)"/>
    <ellipse cx="${x+w/2}" cy="${y+h-4}" rx="${w*.70}" ry="18" fill="url(#${id}Foot)"/>
    <path d="M${x+16} ${y+13} Q${x+9} ${y+h*.5} ${x+16} ${y+h-9}" stroke="url(#${id}Beam)" fill="none" stroke-width="7" opacity=".27"/>
    <path d="M${x+15} ${y+13} Q${x+10} ${y+h*.5} ${x+15} ${y+h-9}" stroke="url(#${id}Beam)" fill="none" stroke-width="2.1" opacity=".76"/>
    <path d="M${x+w-16} ${y+13} Q${x+w-9} ${y+h*.5} ${x+w-16} ${y+h-9}" stroke="url(#${id}Beam)" fill="none" stroke-width="5.6" opacity=".20"/>
    <path d="M${x+w-15} ${y+13} Q${x+w-10} ${y+h*.5} ${x+w-15} ${y+h-9}" stroke="url(#${id}Beam)" fill="none" stroke-width="1.8" opacity=".53"/>
    <rect x="${x-4}" y="${y-4}" width="${w+8}" height="${h+12}" fill="url(#${id}GlassRef)"/>
    ${mirrorColumns}${mirrorBands}
    <path d="M${x+12} ${y+13} Q${x+w/2} ${y+3} ${x+w-12} ${y+13}" fill="none" stroke="#fff4e6" stroke-width="1" opacity=".20"/>
    <path d="M${x+9} ${y+h-10} Q${x+w/2} ${y+h+5} ${x+w-9} ${y+h-10}" fill="none" stroke="url(#${id}FloorLine)" stroke-width="3.1" opacity=".86"/>
    <path d="M${x+12} ${y+17} V${y+h-20}" stroke="#fff5de" stroke-width="1.1" stroke-linecap="round" opacity=".26"/>
    <path d="M${x+w-13} ${y+17} V${y+h-20}" stroke="#d4edff" stroke-width=".9" stroke-linecap="round" opacity=".22"/>
  </g>
  <path d="${opening}" fill="none" stroke="#c1d4de" stroke-opacity=".44" stroke-width="1.1"/>`;
};
const statusBox=(x,y,label,active,id)=>`${historyHit(x-38,y-17,76,30,id)}<rect x="${x-37}" y="${y-19}" width="74" height="28" rx="7" fill="#102a36" stroke="${active?'#72dcb1':'#70869b'}"/>${t(x,y,label,15,active?'#c6ffe5':'#c0d0dc',700)}`;
// A matched pair of machined 3D pump dials, with recessed impellers.
const pumpDial=(x,y,active,speedPct=undefined)=>{
  const id='pump3d'+x;
  // Only the Daikin pump has a speed input; keep the floor pump unchanged.
  const variable=speedPct!==undefined;
  const pct=Number.isFinite(speedPct)?Math.max(0,Math.min(100,speedPct)):null;
  const running=active && (pct===null || pct>0);
  const period=variable&&pct!==null&&pct>0?65000/Math.max(1,pct):1470;
  const seconds=(period/1000).toFixed(3);
  let phase=(Date.now()%1470)/1470*360;
  if(variable){
    const cache=this.__wpPumpPhase42||(this.__wpPumpPhase42={});
    const now=Date.now(),prev=cache[id];
    phase=prev?((prev.phase+(prev.running?(now-prev.at)*360/prev.period:0))%360):0;
    cache[id]={phase,at:now,period,running};
  }
  const rim=active?'#51cda6':'#718596',light=active?'#b9ffdf':'#a2b3be';
  return `<g transform="translate(${x} ${y})"><defs>
  <linearGradient id="${id}Steel" x1="0%" y1="0%" x2="95%" y2="100%"><stop stop-color="#e0e9ed"/><stop offset=".23" stop-color="#8ba1ac"/><stop offset=".51" stop-color="#293b46"/><stop offset=".75" stop-color="#718691"/><stop offset="1" stop-color="#15242c"/></linearGradient>
  <radialGradient id="${id}Well" cx="38%" cy="28%" r="80%"><stop stop-color="#426270"/><stop offset=".45" stop-color="#142d39"/><stop offset="1" stop-color="#07141d"/></radialGradient>
  <linearGradient id="${id}Blade" x1="0%" y1="0%" x2="100%" y2="100%"><stop stop-color="#bed0d6"/><stop offset=".36" stop-color="#75919d"/><stop offset="1" stop-color="#233c4b"/></linearGradient>
  <radialGradient id="${id}Hub" cx="31%" cy="25%"><stop stop-color="#f0fafb"/><stop offset=".4" stop-color="#92a8ae"/><stop offset="1" stop-color="#364a54"/></radialGradient>
  </defs><ellipse cx="0" cy="2" rx="20" ry="19" fill="#020710" opacity=".8"/><circle r="19.5" fill="url(#${id}Steel)" stroke="#192c37" stroke-width=".8"/><circle r="16.8" fill="#0b1c25" stroke="#90a5ad" stroke-width=".7"/><circle r="15.3" fill="none" stroke="${rim}" stroke-width="1.7" opacity="${active?1:.48}"/><circle r="13.4" fill="url(#${id}Well)" stroke="#0a1a21" stroke-width="1"/>
  <g transform="rotate(${running||variable?phase.toFixed(2):0})"><g style="${running?'transform-origin:0px 0px;animation:wpPumpRotor307 '+seconds+'s linear infinite':''}">${running?'<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="'+seconds+'s" repeatCount="indefinite"/>':''}
  ${[0,90,180,270].map(a=>`<path d="M0 -3C-4 -5 -8 -9 -5 -11.5C1 -14 7 -10 6 -5Q4 -2 0 -3Z" fill="url(#${id}Blade)" stroke="#9aafb9" stroke-width=".35" transform="rotate(${a})"/>`).join('')}</g></g><circle r="3.1" fill="url(#${id}Hub)" stroke="#b4c6cf" stroke-width=".5"/>
  <path d="M-15 -8 A17 17 0 0 1 11 -13" stroke="#e4f2f7" stroke-width="1.1" fill="none" opacity=".65"/><circle cx="11" cy="11" r="1.6" fill="${light}" opacity="${active?1:.4}"/></g>`;
};
// Same diameter, machined bezel and lever for both valve actuators.
// Keep visual motion continuous when the measured position changes.
const valveDial=(x,y,kind,angle)=>{
  const id='valve3d'+x,r=13.8;
  const cache=this.__wpValve303||(this.__wpValve303={});
  const now=Date.now(),prev=cache[id];
  let from=angle;
  if(angle!==null && prev && prev.target!==null){
    const f=clamp((now-prev.at)/620,0,1);
    const curr=prev.from+(prev.target-prev.from)*f;
    if(prev.target!==angle) cache[id]={from:curr,target:angle,at:now};
    else from=curr;
  }
  if(!cache[id] || cache[id].target!==angle)cache[id]={from:from,target:angle,at:now};
  const motion=cache[id];
  const f=clamp((now-motion.at)/620,0,1);
  const remaining=Math.max(0,620-(now-motion.at));
  const shown=angle===null?0:motion.from+(motion.target-motion.from)*f;
  const fixed=kind==='mix'?'M-8.5 0H0':'M8.5 0H0';
  return `<g transform="translate(${x} ${y})"><defs>
  <linearGradient id="${id}Metal" x1="0%" y1="0%" x2="100%" y2="100%"><stop stop-color="#e1e9ed"/><stop offset=".22" stop-color="#a7b6bc"/><stop offset=".49" stop-color="#344b57"/><stop offset=".76" stop-color="#8298a1"/><stop offset="1" stop-color="#20333c"/></linearGradient>
  <radialGradient id="${id}Face" cx="36%" cy="25%" r="85%"><stop stop-color="#3d5969"/><stop offset=".5" stop-color="#173342"/><stop offset="1" stop-color="#0a1c29"/></radialGradient>
  <linearGradient id="${id}Arm" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="#d5f3e7"/><stop offset=".42" stop-color="#83cbb9"/><stop offset="1" stop-color="#2f746a"/></linearGradient>
  </defs><ellipse cy="1.5" rx="${r+1}" ry="${r}" fill="#030b13" opacity=".85"/><circle r="${r}" fill="url(#${id}Metal)" stroke="#283e49" stroke-width=".8"/><circle r="11.4" fill="url(#${id}Face)" stroke="#b2c2c8" stroke-width=".65"/>
  <g stroke="#6b909e" stroke-width="1.2" stroke-linecap="round"><path d="M-10 0h2M10 0h-2M0 10v-2"/></g>
  ${angle===null?'':`<path d="${fixed}" stroke="#091820" stroke-width="4.3" stroke-linecap="round"/><path d="${fixed}" stroke="url(#${id}Arm)" stroke-width="2.9" stroke-linecap="round"/><g transform="rotate(${shown.toFixed(2)})">${remaining>0 && Math.abs(shown-angle)>.05?`<animateTransform attributeName="transform" type="rotate" from="${shown.toFixed(2)}" to="${angle}" dur="${remaining/1000}s" fill="freeze"/>`:''}<path d="M0 0H8.5" stroke="#07161e" stroke-width="4.4" stroke-linecap="round"/><path d="M0 0H8.5" stroke="url(#${id}Arm)" stroke-width="2.9" stroke-linecap="round"/><path d="M2 -.7H7.3" stroke="#d7f8e9" stroke-width=".65" stroke-linecap="round"/></g>`}
  <circle r="2.6" fill="url(#${id}Metal)" stroke="#1b303a" stroke-width=".5"/><path d="M-9 -7 A11.7 11.7 0 0 1 7 -9" stroke="#e9f4f8" stroke-width=".9" fill="none" opacity=".62"/></g>`;
};
const glassText=(x,y,label,v,id,trend=null)=>`${historyHit(x-54,y-17,108,49,id)}${t(x,y,label,13,'#c7c7bd',500)}${t(x,y+21,fmt(v)+' °C',19,'#e1d7bc',600)}${trendBeforeText(x,y+21,trend,fmt(v)+' °C',19,'#e1d7bc')}`;
const cardBg=(x,y,w,h,fill='panel')=>`<g pointer-events="none">
  <rect x="${x+1}" y="${y+2}" width="${w-2}" height="${h-1}" rx="14" fill="#030b12" opacity=".8"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="url(#${fill})" stroke="url(#wp77CardEdge)" stroke-width="1.25"/>
  <rect x="${x+1.6}" y="${y+1.6}" width="${w-3.2}" height="${h-3.2}" rx="12.5" fill="url(#wp77GlassSheen)" opacity=".8"/>
  <path d="M${x+14} ${y+1.4} H${x+w-14}" stroke="#bce9ff" stroke-width=".75" opacity=".23"/>
</g>`;
// Original-style outline pictograms, with all readings still bound to live entities.
const lowerIcon=(kind,x,y,col='#e1ecf3',size=30)=>{
  const icons={
    sofa:'M4 13V9Q4 6 7 6H21Q24 6 24 9V13M4 13Q1 13 1 16V19Q1 22 4 22H24Q27 22 27 19V16Q27 13 24 13H21V18H7V13Z M5 22V25M23 22V25',
    shower:'M5 24V10Q5 3 12 3Q19 3 19 10 M13 11H25Q25 6 19 6Q13 6 13 11Z M15 15V17M19 15V17M23 15V17M15 20V22M19 20V22M23 20V22 M2 25H8',
    toilet:'M6 3H23V12Q23 15 20 15H9Q6 15 6 12Z M6 16H23Q22 21 17 22V25H22V27H7V25H12V22Q7 21 6 16Z',
    house:'M2 14L14 3L26 14 M6 12V25H22V12 M11 25V17H17V25 M21 5V9',
    bed:'M2 24V8M26 24V11M2 19H26V14Q26 10 22 10H16Q14 10 14 14V19 M5 10H10Q13 10 13 14H5Z M2 22H26',
    leaf:'M4 25Q7 15 20 10M5 20Q0 8 15 7Q23 7 26 2Q27 20 14 22Q9 23 5 20',
    bolt:'M16 1L4 16H13L11 28L25 11H16Z',
    heat:'M5 27Q0 21 5 15T5 2M14 27Q9 21 14 15T14 2M23 27Q18 21 23 15T23 2',
    calendar:'M5 6H23Q26 6 26 9V24Q26 27 23 27H5Q2 27 2 24V9Q2 6 5 6Z M8 2V10M20 2V10M2 13H26M8 18H9M14 18H15M20 18H21M8 23H9M14 23H15',
    frost:'M14 1V27M3 7L25 21M3 21L25 7M10 5L14 9L18 5M10 23L14 19L18 23M4 12L9 11L9 6M24 16L19 17L19 22M4 16L9 17L9 22M24 12L19 11L19 6'
  };
  return `<g transform="translate(${x} ${y}) scale(${size/28})" fill="none" stroke="${col}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[kind]||icons.house}"/></g>`;
};
const litLowerIcon=(kind,x,y,col,size,glow=col)=>`<g pointer-events="none"><g filter="url(#wp77IconGlow)" opacity=".9">${lowerIcon(kind,x,y,glow,size)}</g>${lowerIcon(kind,x,y,col,size)}</g>`;
const metricNew=(x,y,w,label,sub,value,col,id,icon,fill)=>{
  const g='wp77Metric'+x, hue=fill==='metricGreen'?'#35df79':fill==='metricGold'?'#ff8b24':'#12a8ff';
  const wave='M'+(x+2)+' '+(y+105)+' C'+(x+w*.21)+' '+(y+115)+' '+(x+w*.36)+' '+(y+121)+' '+(x+w*.53)+' '+(y+108)+' S'+(x+w*.82)+' '+(y+88)+' '+(x+w-2)+' '+(y+95);
  const wave2='M'+(x+2)+' '+(y+119)+' C'+(x+w*.30)+' '+(y+104)+' '+(x+w*.41)+' '+(y+112)+' '+(x+w*.59)+' '+(y+114)+' S'+(x+w*.85)+' '+(y+100)+' '+(x+w-2)+' '+(y+108);
  return `<defs>
    <clipPath id="${g}Clip"><rect x="${x+1}" y="${y+1}" width="${w-2}" height="122" rx="13"/></clipPath>
    <radialGradient id="${g}Halo" cx="52%" cy="102%" r="62%" gradientTransform="translate(0 .54) scale(1 .46)"><stop stop-color="${hue}" stop-opacity=".85"/><stop offset=".46" stop-color="${hue}" stop-opacity=".3"/><stop offset="1" stop-color="${hue}" stop-opacity="0"/></radialGradient>
    <radialGradient id="${g}Hot" cx="40%" cy="50%" r="55%"><stop stop-color="${col}" stop-opacity=".82"/><stop offset=".36" stop-color="${hue}" stop-opacity=".46"/><stop offset="1" stop-color="${hue}" stop-opacity="0"/></radialGradient>
    <linearGradient id="${g}WaveFill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${hue}" stop-opacity=".02"/><stop offset=".53" stop-color="${hue}" stop-opacity=".26"/><stop offset="1" stop-color="${hue}" stop-opacity=".06"/></linearGradient>
    <linearGradient id="${g}WaveLine"><stop stop-color="${hue}" stop-opacity=".22"/><stop offset=".34" stop-color="${col}" stop-opacity=".96"/><stop offset=".6" stop-color="${hue}"/><stop offset=".84" stop-color="${col}" stop-opacity=".68"/><stop offset="1" stop-color="${hue}" stop-opacity=".05"/></linearGradient>
  </defs>
  ${cardBg(x,y,w,124,fill)}
  <g clip-path="url(#${g}Clip)" pointer-events="none">
    <ellipse cx="${x+w*.48}" cy="${y+122}" rx="${w*.57}" ry="31" fill="url(#${g}Hot)" opacity=".85"/>
    <path d="${wave} L${x+w-2} ${y+124} H${x+2}Z" fill="url(#${g}WaveFill)"/>
    <path d="${wave2} L${x+w-2} ${y+124} H${x+2}Z" fill="${hue}" opacity=".085"/>
    <path d="${wave2}" stroke="${hue}" stroke-width="1.1" opacity=".36" fill="none"/>
    <path d="${wave}" stroke="${hue}" stroke-width="7" opacity=".75" filter="url(#wp77WaveGlow)" fill="none"/>
    <path d="${wave}" stroke="url(#${g}WaveLine)" stroke-width="1.7" fill="none"/>
    <ellipse cx="${x+w*.48}" cy="${y+123}" rx="${w*.43}" ry="2" fill="url(#${g}Hot)" opacity=".95"/>
  </g>
  ${litLowerIcon(icon,x+34,y+19,col,31,hue)}${t(x+82,y+32,label,20,'#eaf3fa',500,'start')}${sub?t(x+82,y+49,sub,14,'#bdcfdd',400,'start'):''}
  ${t(x+w/2,y+91,value,37,col,700)}${historyHit(x,y,w,124,id,label)}`;
};
// Fine ice crystals concentrated at the right edge, no animation or random redraw.
const frostTexture=()=>{
  let seed=771;const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
  return `<g clip-path="url(#wp77FrostClip)" mask="url(#wp77FrostFade)" pointer-events="none">
    <rect x="1315" y="757" width="328" height="122" rx="13" fill="url(#frostCard)"/>
    ${Array.from({length:28},(_,i)=>{
      const x=1525+rand()*133,y=745+rand()*139,r=8+rand()*26,rot=rand()*60;
      const branches=Array.from({length:6},(_,j)=>{
        const k=r*(.75+rand()*.23),u=k*.53;
        return `<path transform="rotate(${j*60})" d="M0 0 V${-k} M0 ${-u} L${-k*.26} ${-u-k*.22} M0 ${-u} L${k*.26} ${-u-k*.22}" stroke-width="${.6+rand()*.6}"/>`;
      }).join('');
      return `<g transform="translate(${x} ${y}) rotate(${rot})" fill="none" stroke="#8bd4ff" opacity="${.12+rand()*.2}" stroke-linecap="round">${branches}</g>`;
    }).join('')}
    ${Array.from({length:22},()=>{
      const x=1571+rand()*82,y=752+rand()*128,r=4+rand()*14;
      return `<path d="M${x} ${y}l${r} ${r*.38}l${-r*.4} ${r*.77}l${-r*.7} ${-r*.5}Z" fill="#4aafe9" opacity="${.04+rand()*.12}"/>`;
    }).join('')}
  </g>`;
};
const pc = (v,id) => fmt(v,2)+' '+(unit(id)||'kW');
const rooms = [roomRows[1],roomRows[0],...roomRows.slice(2)];
// Show demand only while the room thermostat reports actual heating.
// Original luminous fire pictogram, with curved flame tongues and radiant glow.
const heatDemandFlame=(cl,x,y)=>{
  if(cl?.attributes?.hvac_action!=='heating')return '';
  const id='fire48_'+Math.round(x);
  return `<g transform="translate(${x} ${y}) scale(.36)" pointer-events="none">
    <defs>
    <radialGradient id="${id}_aura" cx="50%" cy="65%" r="57%"><stop stop-color="#ff970a" stop-opacity=".42"/><stop offset=".5" stop-color="#ff6a04" stop-opacity=".17"/><stop offset="1" stop-color="#ff4800" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}_outer" x1="20%" y1="100%" x2="65%" y2="0%"><stop stop-color="#ffb02d"/><stop offset=".30" stop-color="#f96808"/><stop offset=".68" stop-color="#ff7c00"/><stop offset="1" stop-color="#ffb32a" stop-opacity=".72"/></linearGradient>
    <linearGradient id="${id}_fold" x1="5%" y1="80%" x2="95%" y2="20%"><stop stop-color="#ff7800"/><stop offset=".25" stop-color="#ffd621"/><stop offset=".44" stop-color="#fff5a2"/><stop offset=".60" stop-color="#ffce1d"/><stop offset="1" stop-color="#fd6b00"/></linearGradient>
    <linearGradient id="${id}_high" x1="25%" y1="90%" x2="90%" y2="0%"><stop stop-color="#ffd021"/><stop offset=".28" stop-color="#fff6a2"/><stop offset=".52" stop-color="#ffe63f"/><stop offset=".8" stop-color="#ffab09"/><stop offset="1" stop-color="#ff9105" stop-opacity=".6"/></linearGradient>
    <linearGradient id="${id}_shadow" x1="0%" y1="100%" x2="80%" y2="0%"><stop stop-color="#a42c02" stop-opacity=".7"/><stop offset=".5" stop-color="#e84f00" stop-opacity=".76"/><stop offset="1" stop-color="#fd9b00" stop-opacity=".25"/></linearGradient>
    <filter id="${id}_soft"><feGaussianBlur stdDeviation=".75"/></filter>
    </defs>
    <ellipse cx="40" cy="58" rx="39" ry="48" fill="url(#${id}_aura)"/>
    <path d="M37 99C17 97 9 86 13 73C18 59 12 50 16 39C20 49 24 48 24 40C23 29 38 24 37 10C47 27 36 36 46 45C52 40 56 34 54 22C66 39 55 47 62 57C77 77 69 92 52 98Z" fill="#f35d00" opacity=".8" filter="url(#${id}_soft)"/>
    <path d="M38 98C17 98 12 83 19 70C25 56 14 48 19 35C22 49 32 49 30 39C28 27 42 21 38 8C50 27 40 35 46 44C54 44 58 30 56 25C65 40 56 49 64 58C77 77 67 95 51 98Z" fill="url(#${id}_outer)"/>
    <path d="M39 96C24 84 39 77 31 64C24 53 23 48 29 40C35 31 39 22 38 13C43 29 34 43 42 54C50 67 43 79 42 89Z" fill="url(#${id}_fold)" filter="url(#${id}_soft)"/>
    <path d="M44 97C34 89 47 81 42 67C37 54 49 48 50 42C48 55 59 60 51 74C46 82 56 84 51 95Z" fill="url(#${id}_shadow)"/>
    <path d="M38 99C19 99 15 86 21 75C25 67 19 62 12 58C26 62 32 68 27 80C24 89 31 92 38 99Z" fill="url(#${id}_high)"/>
    <path d="M42 98C39 88 47 83 51 74C54 65 51 59 58 50C55 63 68 65 65 76C63 88 53 93 51 98Z" fill="url(#${id}_high)"/>
    <path d="M41 94C34 82 43 77 39 68C36 61 36 58 40 54C38 66 49 67 46 77C43 85 43 91 41 94Z" fill="#ffec62" opacity=".92"/>
    <path d="M31 38C34 30 39 25 39 18C40 29 34 37 34 43" fill="none" stroke="#fff3a0" stroke-width="1.2" stroke-linecap="round" opacity=".82"/>
    <path d="M54 77C59 68 55 62 58 58" fill="none" stroke="#fff3a0" stroke-width="1.4" stroke-linecap="round" opacity=".9"/>
    <path d="M48 13C45 7 49 4 48 1C53 7 53 10 48 13Z" fill="#ffbe24" opacity=".82" filter="url(#${id}_soft)"/>
    <path d="M22 30C19 25 22 22 23 19C26 25 24 28 22 30Z" fill="#ffc52d" opacity=".77"/>
  </g>`;
};

const footer = `<defs>
  <linearGradient id="footerRoom" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#122b39"/><stop offset=".24" stop-color="#0b1d28"/><stop offset=".72" stop-color="#0a1a23"/><stop offset="1" stop-color="#102837"/></linearGradient>
  <linearGradient id="metricGreen" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#102c2e"/><stop offset=".33" stop-color="#091d25"/><stop offset=".74" stop-color="#091b1d"/><stop offset="1" stop-color="#0b3829"/></linearGradient>
  <linearGradient id="metricBlue" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#13364e"/><stop offset=".26" stop-color="#0b2435"/><stop offset=".74" stop-color="#0a1c2a"/><stop offset="1" stop-color="#0d3451"/></linearGradient>
  <linearGradient id="metricGold" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#243039"/><stop offset=".32" stop-color="#171e24"/><stop offset=".73" stop-color="#161b20"/><stop offset="1" stop-color="#402914"/></linearGradient>
  <linearGradient id="wp77CardEdge" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#8fbbd0"/><stop offset=".24" stop-color="#52778a"/><stop offset=".52" stop-color="#314d60"/><stop offset="1" stop-color="#638398"/></linearGradient>
  <linearGradient id="wp77GlassSheen" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#c5eaff" stop-opacity=".08"/><stop offset=".3" stop-color="#a1d3f0" stop-opacity="0"/><stop offset=".82" stop-color="#a1d3f0" stop-opacity="0"/><stop offset="1" stop-color="#74bded" stop-opacity=".1"/></linearGradient>
  <filter id="wp77WaveGlow" x="-25%" y="-180%" width="150%" height="460%"><feGaussianBlur stdDeviation="3.1"/></filter>
  <filter id="wp77IconGlow" x="-70%" y="-70%" width="240%" height="240%"><feGaussianBlur stdDeviation="2.3"/></filter>
  <radialGradient id="frostCard" cx="100%" cy="40%" r="80%"><stop stop-color="#1b89de" stop-opacity=".57"/><stop offset=".55" stop-color="#1d66aa" stop-opacity=".23"/><stop offset="1" stop-color="#4ca5ed" stop-opacity="0"/></radialGradient>
  <clipPath id="wp77FrostClip"><rect x="1315" y="757" width="328" height="122" rx="13"/></clipPath>
  <linearGradient id="wp77FrostMask"><stop offset=".46" stop-color="black"/><stop offset=".78" stop-color="#9d9d9d"/><stop offset="1" stop-color="white"/></linearGradient>
  <mask id="wp77FrostFade" maskUnits="userSpaceOnUse" x="1315" y="757" width="328" height="122"><rect x="1315" y="757" width="328" height="122" fill="url(#wp77FrostMask)"/></mask>
  </defs>
  ${cardBg(28,647,1616,94,'footerRoom')}
  ${rooms.map(([name,cl],i)=>{const x=28+i*1616/7;const cur=name==='Woonkamer'?roomCurrent:roomValue(cl,'current_temperature');const req=name==='Woonkamer'?roomTarget:roomValue(cl,'temperature');return `${i?'<path d="M'+x+' 660v68" stroke="#456173" opacity=".8"/>':''}${lowerIcon(['sofa','shower','toilet','house','bed','bed','bed'][i],x+34,660,'#e0eaf2',31)}${t(x+80,674,name,17,'#e0eaf2',500,'start')}${heatDemandFlame(cl,x+198,652)}${t(x+80,704,fmt(cur)+' °C',27,'#ffd7a1',700,'start')}${t(x+80,726,'Gewenst',13,'#c7dae7',400,'start')}${t(x+146,726,fmt(req)+' °C',14,'#ffd7a1',500,'start')}${historyHit(x,647,1616/7,94,cl?.entity_id||'climate.arduino_ethernet_'+name.toLowerCase().replace(/ /g,'_'))}`;}).join('')}
  ${metricNew(28,756,264,'COP','',fmt(cop,2),'#76e5a5','sensor.daikin_altherma_4_cop','leaf','metricGreen')}
  ${metricNew(310,756,260,'Elektrisch','(opname)',pc(electric,'sensor.daikin_altherma_4_opgenomen_vermogen'),'#9fddff','sensor.daikin_altherma_4_opgenomen_vermogen','bolt','metricBlue')}
  ${metricNew(588,756,300,'Thermisch','(afgifte)',pc(thermal,'sensor.daikin_altherma_4_thermisch_vermogen_warmtepomp'),'#ffd297','sensor.daikin_altherma_4_thermisch_vermogen_warmtepomp','heat','metricGold')}
  ${cardBg(906,756,390,124,'metricBlue')}
  ${litLowerIcon('calendar',929,769,'#9fddff',31,'#22b8ff')}${t(986,787,'Vandaag · warmte',20,'#eaf3fa',500,'start')}
  ${t(929,821,'CV (ruimteverwarming)',16,'#d0e4f2',400,'start')}${t(1276,821,fmt(thermalCvToday,2)+' kWh',20,'#e5f1fc',600,'end')}
  ${t(929,853,'WW (warm tapwater)',16,'#d0e4f2',400,'start')}${t(1276,853,fmt(thermalWwToday,2)+' kWh',20,'#e5f1fc',600,'end')}
  ${historyHit(920,800,360,29,'sensor.wp_thermisch_cv_vandaag')}${historyHit(920,830,360,35,'sensor.wp_thermisch_ww_vandaag')}
  ${cardBg(1314,756,330,124,'metricBlue')}${frostTexture()}
  ${litLowerIcon('frost',1338,769,'#c0f1ff',32,'#24baff')}${t(1383,786,'Laatste ontdooiing',18,'#eaf3fa',500,'start')}
  <path d="M1479 804V862" stroke="#4f6c82" stroke-width="1"/>
  ${t(1398,817,'Geleden',15,'#cbddeb')}${t(1398,847,defrostAge,22,'#e9f4fc',500)}
  ${t(1561,817,'Duur',15,'#cbddeb')}${t(1561,847,defrostDurationText,22,'#e9f4fc',500)}
  ${historyHit(1314,756,330,124,'sensor.wp_ontdooiing_recorder')}`;
const background3D = "./asset_df100a0725c88500.webp";
const main = `
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1672 891" style="display:block;width:100%;min-width:1050px;height:auto;font-family:Arial,sans-serif;background:#0a1623 url('${background3D}') top left / 100% auto no-repeat">
<defs><filter id="pipeGlow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter><linearGradient id="panel" x1="0%" y1="0%" x2="100%" y2="100%"><stop stop-color="#1b344a"/><stop offset="1" stop-color="#0b1c2a"/></linearGradient></defs>
<image href="${background3D}" xlink:href="${background3D}" x="0" y="0" width="1672" height="941" preserveAspectRatio="none"/>
<defs>
  <filter id="wpCopperMetal72" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 1 0 0  0 0 1 0 0  0 0 1 0 0  0 0 0 1 0"/><feComponentTransfer><feFuncR type="table" tableValues="0.02745 0.06275 0.22353 0.39608 0.53333 0.67059 0.80784 0.90196 0.97255 1.00000 1.00000"/><feFuncG type="table" tableValues="0.06275 0.09804 0.15294 0.18824 0.26275 0.34118 0.50196 0.65098 0.79216 0.89804 0.95294"/><feFuncB type="table" tableValues="0.10980 0.13333 0.12549 0.10196 0.11373 0.17647 0.31765 0.45490 0.61569 0.73333 0.86275"/></feComponentTransfer></filter>
  <filter id="wpCopperEdge72" color-interpolation-filters="sRGB" x="-4%" y="-4%" width="108%" height="108%"><feGaussianBlur stdDeviation=".75"/></filter>
  <mask id="wpCopperPipeMask72" maskUnits="userSpaceOnUse" x="0" y="0" width="1672" height="941"><g filter="url(#wpCopperEdge72)"><path d="M0 525 H99" stroke="white" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M287 516 H300 Q319 516 319 537 V581 Q319 601 341 601 H1232 Q1253 601 1253 581 V542" stroke="white" stroke-width="19" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M514 514 Q537 529 549 529 H974" stroke="white" stroke-width="20" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M865 345 V529" stroke="white" stroke-width="18" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M1191 529 H1253 V470 Q1253 449 1273 449 H1345" stroke="white" stroke-width="19" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M1253 529 V541" stroke="white" stroke-width="19" stroke-linecap="round" stroke-linejoin="round" fill="none"/><rect x="848" y="506" width="34" height="35" rx="4" fill="white"/><rect x="1237" y="513" width="29" height="30" rx="4" fill="white"/></g></mask>
</defs>
<image href="${background3D}" xlink:href="${background3D}" x="0" y="0" width="1672" height="941" preserveAspectRatio="none" mask="url(#wpCopperPipeMask72)" filter="url(#wpCopperMetal72)" pointer-events="none"/>
<!-- Continuous seven-pass floor-heating meander; isolated vector overlay. -->
<image href="./asset_cd148d0ef20d7f67.svg" x="325" y="327" width="344" height="193" preserveAspectRatio="none" pointer-events="none"/>
<!-- The physical hardware uses the same natural-size artwork on both sides. -->
<defs>
  <pattern id="pumpClean" patternUnits="userSpaceOnUse" x="638" y="248" width="112" height="94" viewBox="910 248 57 94" preserveAspectRatio="none"><image href="${background3D}" xlink:href="${background3D}" x="0" y="0" width="1672" height="941" preserveAspectRatio="none"/></pattern>
  <pattern id="valveClean" patternUnits="userSpaceOnUse" x="815" y="248" width="95" height="98" viewBox="910 248 57 98" preserveAspectRatio="none"><image href="${background3D}" xlink:href="${background3D}" x="0" y="0" width="1672" height="941" preserveAspectRatio="none"/></pattern>
  <pattern id="pumpSame" patternUnits="userSpaceOnUse" x="658" y="270" width="85" height="68" viewBox="1239 134 85 68" preserveAspectRatio="none"><image href="${background3D}" xlink:href="${background3D}" x="0" y="0" width="1672" height="941" preserveAspectRatio="none"/></pattern>
  <pattern id="valveSame" patternUnits="userSpaceOnUse" x="824" y="270" width="76" height="67" viewBox="1154 135 76 67" preserveAspectRatio="none"><image href="${background3D}" xlink:href="${background3D}" x="0" y="0" width="1672" height="941" preserveAspectRatio="none"/></pattern>
  <linearGradient id="wpMixReturnMetal" x1="0%" y1="0%" x2="100%" y2="0%"><stop stop-color="#462614"/><stop offset=".35" stop-color="#d89a68"/><stop offset=".62" stop-color="#8f4b24"/><stop offset="1" stop-color="#482612"/></linearGradient>
</defs>
<rect x="638" y="248" width="112" height="94" fill="url(#pumpClean)"/>
<rect x="815" y="248" width="95" height="98" fill="url(#valveClean)"/>
<path d="M865 329V347" stroke="#101c29" stroke-width="11"/><path d="M865 329V347" stroke="url(#wpMixReturnMetal)" stroke-width="8"/>
<g transform="translate(77 0)"><path d="M658 299H673V291Q677 286 685 285V275Q701 270 713 275V285Q723 287 728 299H736V316H728Q720 330 701 332Q681 330 674 317H658Z" fill="url(#pumpSame)"/></g>
<path d="M824 297H842V290H850V274H879V290H887V297H900V317H879V335H851V317H824Z" fill="url(#valveSame)"/>
<defs>
  <linearGradient id="headerBackground" x2="0" y2="1"><stop stop-color="#08131c"/><stop offset="1" stop-color="#0b1c29"/></linearGradient>
  <linearGradient id="headerStatus" x2="0" y2="1"><stop stop-color="${accent}" stop-opacity=".36"/><stop offset=".5" stop-color="#112c29" stop-opacity=".96"/><stop offset="1" stop-color="${accent}" stop-opacity=".23"/></linearGradient>
  <linearGradient id="headerHouse" x2="0" y2="1"><stop stop-color="#8cedff"/><stop offset="1" stop-color="#189ce3"/></linearGradient>
  <linearGradient id="headerEdge"><stop stop-color="#1b5979" stop-opacity=".18"/><stop offset=".5" stop-color="#2aaef4" stop-opacity=".8"/><stop offset="1" stop-color="#1b5979" stop-opacity=".18"/></linearGradient>
</defs>
<rect width="1672" height="82" fill="url(#headerBackground)"/>
<path d="M0 81H1672" stroke="url(#headerEdge)" stroke-width="2"/>
<g transform="translate(49 13)" fill="url(#headerHouse)">
  <path d="M-19 24L12 0L42 24V52Q42 55 38 55H-15Q-19 55-19 52Z" filter="url(#pipeGlow)" opacity=".65"/>
  <path d="M-19 24L12 0L42 24V52Q42 55 38 55H-15Q-19 55-19 52Z"/>
  <g stroke="#154d74" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M12 49V18M12 39L-1 29V25M12 45L25 33V28"/><circle cx="12" cy="17" r="2.7" fill="#154d74"/><circle cx="-1" cy="24" r="2.4" fill="#154d74"/><circle cx="25" cy="27" r="2.4" fill="#154d74"/></g>
</g>
<path d="M130 14V68M1110 14V68M1400 14V68" stroke="#628094" stroke-width="1.3" opacity=".8"/>
${t(157,57,'WARMTEPOMPCENTRALE',42,'#eaf5ff',700,'start')}
<rect x="743" y="20" width="337" height="43" rx="22" fill="url(#headerStatus)" stroke="${accent}" stroke-opacity=".72"/>
<circle cx="768" cy="41.5" r="8" fill="${accent}" filter="url(#pipeGlow)" opacity=".8"/><circle cx="768" cy="41.5" r="6" fill="${accent}"/>
${t(927,48,headerStatusText,headerStatusText.length>27?16:19,'#e7f8f2',500)}
${t(1128,26,'Buiten nu',14,'#c9e0f0',500,'start')}
${t(1128,56,fmt(outside)+' °C',27,'#f1f7ff',600,'start')}
<path d="M1233 16V67" stroke="#466479" opacity=".65"/>
${weatherIcon(weatherCondition,1243,12,weatherRainLevel)}
${t(1264,71,weatherLabel==='Geen weerdata'?'Geen data':weatherLabel,10,'#9cc5dd',500)}
${t(1296,24,'Morgen max.',13,'#c9e0f0',500,'start')}
${t(1296,50,fmt(weatherTomorrowHigh)+' °C',23,'#ffd7a1',600,'start')}
${weatherTomorrowLow!==null?t(1296,69,'Min. '+fmt(weatherTomorrowLow)+' °C',11,'#bcd3e6',500,'start'):''}
${historyHit(1114,5,119,72,'sensor.daikin_altherma_4_buitentemperatuur','Buitentemperatuur')}
${historyHit(1235,5,163,72,weatherId,'Weersverwachting')}
${t(1537,64,digitalClock,64,'#ffd69b',700)}

${flowPath('M1343 334 H1339 Q1326 334 1326 312 V190 Q1326 171 1310 171',pump,wpSupply)}
${flowPath('M1241 171 H1226',pump,wpSupply)}
${flowPath('M1158 171 H324 Q307 171 307 190 V315 Q307 334 291 334',pump&&mode==='WW',wpSupply)}
${flowPath('M1195 226 V264 Q1195 286 1185 286',pump&&mode==='CV',wpSupply)}
${flowPath('M970 307 H903',mixHotFlow,bufferTop,false,mixHotShare??0)}
${flowPath('M822 307 H815 M732 307 H550 Q537 307 537 333 Q537 339.67 521.49 345.56',floorPump,homeSupply)}
${floorWaterFlow(floorPump,homeSupply,homeReturn)}
${flowPath('M865 505 V348',mixBypassFlow,homeReturn,false,mixBypassShare??0)}
${flowPath('M522 519 Q537 529 549 529 H851',floorPump,homeReturn)}
${flowPath('M883 529 H969',mixHotFlow,homeReturn,false,mixHotShare??0)}
${flowPath('M1194 529 H1241',pump&&mode==='CV',wpReturn)}
${flowPath('M1253 516 V470 Q1253 449 1273 449 H1345',pump&&(mode==='CV'||mode==='WW'),wpReturn)}
${flowPath('M294 516 H300 Q319 516 319 537 V581 Q319 601 341 601 H1232 Q1253 601 1253 581 V542',pump&&mode==='WW',wpReturn)}
${flowPath('M0 525 H97',wwUseDetected,coldWater)}
${flowPath('M78 329 V174 Q78 153 99 153 H140 Q154 153 154 164',wwUseDetected,hotWater)}
<image href="./asset_9121b69485dfb41b.png" x="69.66666666666667" y="144.66666666666666" width="1275.6666666666667" height="464.6666666666667" preserveAspectRatio="none" pointer-events="none"/>


${illuminatedTankSwatch(148.5,250,119.5,252,[boilerTop,boilerMid])}
${illuminatedTankSwatch(1010.5,265,149,267,[bufferTop,bufferMid,bufferBottom])}
${glassText(208,274,'Boven',boilerTop,'sensor.warmtepomp_regeling_pt1000_1',boilerTopTrend)}
<g transform="translate(208 315)" stroke="#ffe8be" stroke-width="1.6" fill="none" stroke-linecap="round"><path d="M-9 5Q-9 -4 0 -4T9 5Z M0 -4V-9M-6 8l-3 6M0 8v6M6 8l3 6"/></g>
${t(208,352,'Nog douchen',14,'#fff0d6')}
${t(208,381,shower,28,'#ffe5ac',700)}
${t(208,399,'min:sec',12,'#fff0d6')}
${glassText(208,434,'Midden',boilerMid,'sensor.daikin_altherma_4_boilertemperatuur',boilerMidTrend)}
${glassText(1085,291,'Boven',bufferTop,'sensor.warmtepomp_regeling_pt1000_3',bufferTopTrend)}
${glassText(1085,386,'Midden',bufferMid,'sensor.warmtepomp_regeling_pt1000_4',bufferMidTrend)}
${glassText(1085,475,'Onder',bufferBottom,'sensor.warmtepomp_regeling_pt1000_2',bufferBottomTrend)}
${preloadOn?t(1085,338,'Doel '+fmt(preloadTopGoal)+' °C',12,'#ffe2a1',700):''}
${preloadOn?t(1085,432,'Doel '+fmt(preloadMidGoal)+' °C',12,'#ffe2a1',700):''}


${temp(142,123,hotWater,'sensor.warmtepomp_regeling_pt100_2',true,hotWaterTrend)}
${temp(52,494,coldWater,'sensor.warmtepomp_regeling_pt100_1',false,coldWaterTrend)}
${temp(647,278,homeSupply,'sensor.warmtepomp_regeling_pt100_4',true,homeSupplyTrend)}
${temp(647,567,homeReturn,'sensor.warmtepomp_regeling_pt100_3',false,homeReturnTrend)}
${temp(1300,373,wpSupply,existingEntity('sensor.daikin_altherma_4_aanvoertemperatuur_warmtewisselaar','sensor.daikin_altherma_4_wp_aanvoer_platenwarmtewisselaar'),true,wpSupplyTrend)}
${temp(1300,419,wpReturn,existingEntity('sensor.daikin_altherma_4_wp_retour_naar_platenwarmtewisselaar','sensor.daikin_altherma_4_retourwatertemperatuur'),false,wpReturnTrend)}
${pumpDial(778,307,floorPump)}${statusBox(778,360,pumpWaiting?'WACHT':stateLabel('binary_sensor.warmtepomp_regeling_circulatiepomp'),floorPump,'binary_sensor.warmtepomp_regeling_circulatiepomp')}
${pumpDial(1282,171,pump,pumpPct)}${statusBox(1282,216,stateLabel('binary_sensor.daikin_altherma_4_circulatiepomp'),pump,'binary_sensor.daikin_altherma_4_circulatiepomp')}
${valveDial(865,307,'mix',mixPercent===null?null:90-mixPercent*.9)}
${statusBox(865,360,mixPercent===null?'--':fmt(mixPercent,0)+'%',true,existingEntity('sensor.warmtepomp_regeling_werkelijke_klepaansturing','sensor.warmtepomp_regeling_klepvraag'))}
${valveDial(1195,172,'switch',mode==='WW'?180:mode==='CV'?90:null)}
<!-- The real metal bezel and its shaded face remain visible. -->
<g transform="translate(1580.2 403.0) skewY(-6) scale(.86 1)">
  ${defrost?'<ellipse rx="13" ry="12.8" fill="#07558a" opacity=".82"/>':''}
  <g transform="rotate(-8)" stroke="${defrost?'#a7eeff':'#d0d5d9'}" stroke-width="1.25" opacity="${defrost?1:.86}" stroke-linecap="round" stroke-linejoin="round" fill="none" ${defrost?'filter="url(#pipeGlow)"':''}>
    ${[0,60,120,180,240,300].map(a=>`<path transform="rotate(${a})" d="M0 0V-10 M-3.1 -6.2L0 -9.1L3.1 -6.2"/>`).join('')}
  </g>
</g>
${historyHit(1553,378,54,54,'binary_sensor.daikin_altherma_4_ontdooien_actief_discrete_input')}
${fanRunning?`<defs>
  <clipPath id="fanAperture"><ellipse cx="1452" cy="386" rx="82.5" ry="94.5"/></clipPath>
  <clipPath id="fanHubFixed"><ellipse cx="1452" cy="386" rx="15.4" ry="17.5"/></clipPath>
  <radialGradient id="fanInterior"><stop stop-color="#0c0e10"/><stop offset=".68" stop-color="#050709"/><stop offset=".91" stop-color="#17191b"/><stop offset="1" stop-color="#040506"/></radialGradient>
  <linearGradient id="fanMouldedBlade" x1="0%" y1="0%" x2="95%" y2="65%"><stop stop-color="#090b0d"/><stop offset=".25" stop-color="#1c1e20"/><stop offset=".50" stop-color="#494b4e"/><stop offset=".71" stop-color="#303235"/><stop offset=".94" stop-color="#101214"/><stop offset="1" stop-color="#090b0d"/></linearGradient>
  <linearGradient id="fanBladeTwist" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="#080b0f" stop-opacity=".25"/><stop offset=".3" stop-color="#56595b" stop-opacity=".14"/><stop offset=".63" stop-color="#040506" stop-opacity=".1"/><stop offset="1" stop-color="#05080b" stop-opacity=".6"/></linearGradient>
  <radialGradient id="fanHousingShade"><stop stop-color="#000" stop-opacity=".15"/><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset=".83" stop-color="#000" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
  <g id="fanBlade3D">
    <path d="M-10 -12 C-17 -31 -29 -55 -27 -74 Q-7 -82 14 -75 Q30 -65 26 -49 C21 -29 17 -18 9 -10 Q0 -13 -10 -12Z" fill="#040506" transform="translate(1 1.3)"/>
    <path d="M-10 -12 C-17 -31 -29 -55 -27 -74 Q-7 -82 14 -75 Q30 -65 26 -49 C21 -29 17 -18 9 -10 Q0 -13 -10 -12Z" fill="url(#fanMouldedBlade)" stroke="#1b1d1f" stroke-width=".55"/>
    <path d="M-10 -12 C-17 -31 -29 -55 -27 -74 Q-7 -82 14 -75 Q30 -65 26 -49 C21 -29 17 -18 9 -10 Q0 -13 -10 -12Z" fill="url(#fanBladeTwist)"/>
    <path d="M-26 -73 Q-9 -81 13 -74 Q26 -67 26 -53" fill="none" stroke="#55595b" stroke-width=".55" opacity=".38"/>
    <path d="M-7 -15 Q-11 -39 -16 -68" fill="none" stroke="#6a6d70" stroke-width="1.1" opacity=".18"/>
    <path d="M25 -50 Q20 -29 9 -11" fill="none" stroke="#0a0c0e" stroke-width="1.1" opacity=".7"/>
  </g>
  <image id="fanOriginalArtwork" href="${background3D}" xlink:href="${background3D}" x="0" y="0" width="1672" height="941" preserveAspectRatio="none"/>
  </defs><g clip-path="url(#fanAperture)">
  <g transform="translate(1452 386) scale(1 1.145)">
  <circle r="82.5" fill="url(#fanInterior)"/>
  <circle r="79.5" fill="none" stroke="#3b4042" stroke-width="1" opacity=".55"/>
  <g transform="rotate(${(fanPhase*360).toFixed(2)})"><g style="transform-origin:0px 0px;animation:wpRotor304 ${fanPeriod/1000}s linear infinite"><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="${fanPeriod/1000}s" repeatCount="indefinite"/>
  ${[0,72,144,216,288].map(a=>`<use href="#fanBlade3D" xlink:href="#fanBlade3D" transform="rotate(${a})"/>`).join('')}
  </g></g><circle r="82" fill="url(#fanHousingShade)"/>
  <g fill="none" stroke="#101316" stroke-width=".62" opacity=".63">${Array.from({length:27},(_,i)=>`<circle r="${16+i*2.52}"/>`).join('')}</g>
  <g fill="none" stroke="#777b7e" stroke-width=".33" opacity=".39">${Array.from({length:27},(_,i)=>`<circle r="${16.45+i*2.52}"/>`).join('')}</g>
  <g fill="none" stroke="#202428" stroke-width="1.2" opacity=".82">${Array.from({length:12},(_,i)=>`<path d="M0 -15V-83" transform="rotate(${i*30})"/>`).join('')}</g>
  <g fill="none" stroke="#777c80" stroke-width=".35" opacity=".45">${Array.from({length:12},(_,i)=>`<path d="M.6 -15V-83" transform="rotate(${i*30})"/>`).join('')}</g>
  <circle r="81.5" fill="none" stroke="#111416" stroke-width="2.1"/>
  </g><g clip-path="url(#fanHubFixed)"><use href="#fanOriginalArtwork" xlink:href="#fanOriginalArtwork"/></g></g>`:''}
${historyHit(1360,285,185,210,'binary_sensor.daikin_altherma_4_compressor')}

${t(830,627, 'Gewenste Daikin-aanvoer '+fmt(wpWanted)+' °C  ·  Debiet '+fmt(flow)+' l/min  ·  Pompsnelheid '+fmt(pumpPct,0)+'%  ·  Buffer bruikbaar '+fmt(bufferUsableEnergy,2)+' kWh',16,'#d5e6f4',600)}
${historyHit(400,610,245,24,wpWantedEntity,'Gewenste Daikin-aanvoer')}
${preloadOn?t(835,606,'Voorladen: '+preloadPhase+' · '+preloadDuration,16,'#ffb980',700):''}
${faultActive?t(835,590,'STORING: '+faultShort,18,'#ff7474',700):''}
${footer}
${statusBox(1195,216,mode,mode!=='Onbekend','sensor.daikin_altherma_4_3_wegklep_functie')}
<rect width="1672" height="891" fill="#000000" pointer-events="none" style="opacity:calc(1 - var(--wp-dashboard-brightness, 1));transition:opacity .45s ease"/>
<g pointer-events="none" style="opacity:calc(.72 + .28 * var(--wp-dashboard-brightness, 1))">${glossyPipeLayers.join('')}</g>
<g pointer-events="none">${brightFlowArrows.join('')}</g>
${historyOverlay()}
</svg>`;
return `<div style="width:100%;overflow:visible;touch-action:pan-x pan-y pinch-zoom"><style>@keyframes wpRotor304 { from { transform:rotate(0deg); } to { transform:rotate(360deg); } } @keyframes wpPumpRotor307 { from { transform:rotate(0deg); } to { transform:rotate(360deg); } }</style>${main}</div>`;


}

export function details(states,hass){

  // =====================================
  // BASISFUNCTIES
  // =====================================

  const num = id => {
    const raw = states[id]?.state;
    if (
      raw == null ||
      ['unknown','unavailable','none',''].includes(
        String(raw).toLowerCase()
      )
    ) return null;

    const n = Number(
      String(raw).replace(',','.')
    );
    return Number.isFinite(n) ? n : null;
  };

  const txt = id =>
    states[id]?.state ?? 'Onbekend';

  const on = id =>
    states[id]?.state === 'on';

  const fmt = (n,d=1) =>
    n === null || !Number.isFinite(n)
      ? '--'
      : n.toFixed(d).replace('.',',');

  const clamp = (n,a,b) =>
    Math.max(a,Math.min(b,n));

  const avg = (a,b) =>
    a === null || b === null ? null : (a+b)/2;

  const safe = v => String(v)
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');

  const unit = id =>
    states[id]?.attributes?.unit_of_measurement ?? '';

  // =====================================
  // P1 METER: ACTUEEL NETVERMOGEN
  // De ESP32-P1-meter publiceert standaard kW; als HA W meldt,
  // omrekenen naar kW. Teruglevering is netto export, niet de
  // totale productie van de zonnepanelen.
  // =====================================

  const p1PowerKw = id => {
    const value = num(id);
    if (value === null) return null;
    const u = String(unit(id)).trim().toLowerCase();
    return u === 'w' ? value / 1000 : value;
  };
  const p1ImportKw = p1PowerKw(
    'sensor.esp32_p1_meter_actueel_afgenomen_vermogen'
  );
  const p1ExportKw = p1PowerKw(
    'sensor.esp32_p1_meter_actueel_teruggeleverd_vermogen'
  );

  // =====================================
  // BOILER
  // =====================================

  const boilerTop = num(
    'sensor.warmtepomp_regeling_pt1000_1'
  );

  const boilerMid = num(
    'sensor.daikin_altherma_4_boilertemperatuur'
  );

  const coldWater = num(
    'sensor.warmtepomp_regeling_pt100_1'
  );

  const hotWater = num(
    'sensor.warmtepomp_regeling_pt100_2'
  );

  // =====================================
  // BUFFERVAT
  // =====================================

  const bufferTop = num(
    'sensor.warmtepomp_regeling_pt1000_3'
  );

  const bufferMid = num(
    'sensor.warmtepomp_regeling_pt1000_4'
  );

  const bufferBottom = num(
    'sensor.warmtepomp_regeling_pt1000_2'
  );

  // Arduino 3.1.24: geschatte bruikbare energie boven de
  // actuele gewenste Arduino-aanvoertemperatuur (in kWh).
  const bufferUsableEnergy = num(
    'sensor.warmtepomp_regeling_buffervat_bruikbare_energie_boven_arduino_aanvoer'
  );

  // Actuele voorlaaddoelen uit Arduino MQTT discovery.
  // Entity-ID kan per HA-installatie anders zijn toegekend.
  const goalFrom = ids => {
    for (const id of ids) {
      const val = num(id);
      if (val !== null) return val;
    }
    return null;
  };
  const preloadTopGoal = goalFrom([
    'sensor.warmtepomp_regeling_buffer_actueel_doel_boven',
    'sensor.buffer_actueel_doel_boven',
    'sensor.warmtepomp_regeling_buffer_top_goal_211'
  ]);
  const preloadMidGoal = goalFrom([
    'sensor.warmtepomp_regeling_buffer_actueel_doel_midden',
    'sensor.buffer_actueel_doel_midden',
    'sensor.warmtepomp_regeling_buffer_mid_goal_211'
  ]);

  // =====================================
  // VLOERVERWARMING / ARDUINO
  // =====================================

  const homeSupply = num(
    'sensor.warmtepomp_regeling_pt100_4'
  );

  const homeReturn = num(
    'sensor.warmtepomp_regeling_pt100_3'
  );

  const calculatedMix = num(
    'sensor.warmtepomp_regeling_berekend_mengaandeel'
  );

  const cmd1 = num(
    'sensor.warmtepomp_regeling_werkelijke_klepaansturing'
  );

  const cmd2 = num(
    'sensor.warmtepomp_regeling_klepvraag'
  );

  const mixPercent =
    cmd1 !== null
      ? clamp(cmd1,0,100)
      : cmd2 !== null
        ? clamp(cmd2,0,100)
        : null;

  const maxOpen = num(
    'sensor.warmtepomp_regeling_maximale_klepopening'
  );

  const limited = on(
    'binary_sensor.warmtepomp_regeling_mengklep_begrenzing_actief'
  );

  const limitReason = txt(
    'sensor.warmtepomp_regeling_mengklep_begrenzing_reden'
  );

  const mixMode = txt(
    'sensor.warmtepomp_regeling_mengklep_bedrijfsmodus'
  );

  const fault = txt(
    'sensor.warmtepomp_regeling_storingsoorzaak'
  );

  // STORING: onbekende, normale en lege waarden zijn geen alarm.
  const faultRaw = String(fault ?? '').trim();
  const faultActive = !/^(|geen(?: storing(?:en)?)?|geen fout(?:en)?|none|ok|normaal|normal|unknown|unavailable|onbekend|0|false|niet actief|geen storing aanwezig)$/i.test(faultRaw);
  const faultSerious = /kritiek|critical|ernstig|error|foutcode|alarm|veiligheid|oververhit/i.test(faultRaw);
  const faultShort = faultRaw.length > 55 ? faultRaw.slice(0,52) + '…' : faultRaw;

  // DAGENERGIE: alleen echte dagtellers (kWh); geen integratie
  // van een ogenblikkelijke vermogensmeting in de browser.
  // Via Home Assistant utility_meter kunnen onderstaande IDs
  // worden aangemaakt (dagelijkse cyclus, bron in kWh).
  const dayKwh = id => {
    const e = states[id];
    if (!e || !['kWh'].includes(String(e.attributes?.unit_of_measurement||'').trim())) return null;
    const v = Number(String(e.state).replace(',','.'));
    return Number.isFinite(v) && v >= 0 ? v : null;
  };
  // CV en WW worden afzonderlijk gemeten door het HA-package.
  // De oude totaaltellers worden bewust NIET over CV/WW verdeeld;
  // dat zou onjuiste verbruiken en een onjuiste dag-COP opleveren.
  const electricCvToday = dayKwh('sensor.wp_elektrisch_cv_vandaag');
  const electricWwToday = dayKwh('sensor.wp_elektrisch_ww_vandaag');
  const thermalCvToday = dayKwh('sensor.wp_thermisch_cv_vandaag');
  const thermalWwToday = dayKwh('sensor.wp_thermisch_ww_vandaag');
  const compressorHoursCvToday = num('sensor.wp_compressor_draaiuren_cv_vandaag');
  const compressorHoursWwToday = num('sensor.wp_compressor_draaiuren_ww_vandaag');
  const compressorStartsCvToday = num('sensor.wp_compressor_starts_cv_vandaag');
  const compressorStartsWwToday = num('sensor.wp_compressor_starts_ww_vandaag');
  const dayCOPcvSaved = num('sensor.wp_dag_cop_cv');
  const dayCOPcv = dayCOPcvSaved !== null ? dayCOPcvSaved
    : electricCvToday !== null && thermalCvToday !== null && electricCvToday > 0.01
      ? thermalCvToday / electricCvToday : null;
  // WW-dag-COP uit gemeten WW-energietellers; optionele HA-templatesensor voor historie.
  const dayCOPww = electricWwToday !== null && thermalWwToday !== null && electricWwToday > 0.01
    ? thermalWwToday / electricWwToday : null;

  // Versie 1.1.40: onafhankelijke trigger-dagteller, met herstel na herstart.
  // De oude SQL-dagteller v6 wordt bewust niet meer getoond.
  const defrostCountToday = num('sensor.wp_ontdooicycli_vandaag_v7');
  const fmtHours = h => h === null || !Number.isFinite(h) ? '--' : `${Math.floor(h)}u ${String(Math.floor((h % 1) * 60)).padStart(2,'0')}m`;

  const demand = on(
    'switch.arduino_ethernet_relais_1'
  );

  const floorPump = on(
    'binary_sensor.warmtepomp_regeling_circulatiepomp'
  );

  // Zandloper uitsluitend bij actieve pompstartvertraging.
  // De Arduino geeft dan bij Pomp statusreden:
  // 'Wachten op klepopening: nog 60 s' (aftellend).
  const pumpReasonIds = [
    'sensor.warmtepomp_regeling_pomp_statusreden',
    'sensor.warmtepomp_regeling_pompstatusreden',
    'sensor.warmtepomp_regeling_pomp_status_reden'
  ];
  const pumpReasonEntity = pumpReasonIds
    .map(id => states[id])
    .find(e => e && !['unknown','unavailable'].includes(
      String(e.state).toLowerCase()
    )) || Object.entries(states)
      .filter(([id]) => /^sensor\.warmtepomp_regeling_/.test(id)
        && /pomp/.test(id) && /(status|reden)/.test(id))
      .map(([,e]) => e)
      .find(e => /wachten op klepopening/i.test(String(e.state)));
  const pumpWaiting = !floorPump &&
    /wachten op klepopening/i.test(
      String(pumpReasonEntity?.state ?? '')
    );

  // =====================================
  // KAMERTEMPERATUREN
  // =====================================

  const roomCurrent = num(
    'sensor.xiaomi_klimaat_gateway_temperatuur'
  );

  // De Arduino schat het thermische vermogen naar de woning over
  // de laatste 60 seconden; onbekende waarde blijft zichtbaar als --.
  const houseHeatKw = num('sensor.warmtepomp_regeling_woning_thermisch_vermogen_geschat');

  const thermostat =
    states['climate.arduino_ethernet_woonkamer'];

  const rawTarget =
    thermostat?.attributes?.temperature;

  const target =
    rawTarget == null || rawTarget === ''
      ? NaN
      : Number(String(rawTarget).replace(',','.'));

  const roomTarget =
    Number.isFinite(target) ? target : null;

  // Kamerthermostaten: gebruik bekende Arduino-ID, anders unieke kamerthermostaat.
  const findRoomClimate = room => {
    const exact = states['climate.arduino_ethernet_' + room] || states['climate.arduino_ethernet_' + room.replace(/_/g,'')];
    if (exact) return exact;
    const matches = Object.values(states).filter(e =>
      e.entity_id?.startsWith('climate.') &&
      ([e.entity_id, e.attributes?.friendly_name].some(v => {
        const normalized = String(v || '').toLowerCase().replace(/[^a-z0-9]+/g,'_');
        return ('_' + normalized + '_').includes('_' + room + '_') ||
          ('_' + normalized + '_').includes('_' + room.replace(/_/g,'') + '_');
      })));
    return matches.length === 1 ? matches[0] : null;
  };
  const roomValue = (e, key) => {
    const v = e?.attributes?.[key];
    if (v == null || v === '' || ['unknown','unavailable'].includes(e?.state)) return null;
    const n = Number(String(v).replace(',','.'));
    return Number.isFinite(n) ? n : null;
  };
  const roomRows = [
    ['Badkamer', findRoomClimate('badkamer')],
    ['Woonkamer', thermostat],
    ['Toilet', findRoomClimate('toilet')],
    ['Zolder', findRoomClimate('zolder')],
    ['Slaapkamer 1', findRoomClimate('slaapkamer_1')],
    ['Slaapkamer 2', findRoomClimate('slaapkamer_2')],
    ['Slaapkamer 3', findRoomClimate('slaapkamer_3')]
  ];

  const hvacAction =
    thermostat?.attributes?.hvac_action ??
    'unknown';

  // =====================================
  // DAIKIN ALTHERMA 4
  // =====================================

  // Trend van alle getoonde watertemperaturen, per dashboardkaart onthouden.
  // Update alleen bij een echte temperatuurverandering: de
  // driehoekjes verdwijnen dus niet door update_timer: 1000.
  const tempTrendCache = this.__wpTempTrendCache ||
    (this.__wpTempTrendCache = {});
  const getTempTrend = (key, value) => {
    if (value === null || !Number.isFinite(value)) {
      delete tempTrendCache[key];
      return null;
    }
    const previous = tempTrendCache[key];
    if (!previous) {
      tempTrendCache[key] = {value, direction: null};
      return null;
    }
    const difference = value - previous.value;
    if (Math.abs(difference) >= 0.05) {
      previous.value = value;
      previous.direction = difference > 0 ? 'up' : 'down';
    }
    return previous.direction;
  };

  // Versie 1.0.7: gebruik uitsluitend de WP-waterzijde.
  // Home Assistant kan oude entiteit-ID's bewaren na een naamswijziging.
  // Daarom selecteren we op sensor-ID OF de naam van de PHE-sensor.
  const daikinReading = (ids, namePattern) => {
    const match = ids.map(id => states[id]).find(e =>
      e && Number.isFinite(Number(e.state)) &&
      !['unknown', 'unavailable'].includes(String(e.state).toLowerCase())
    ) || Object.entries(states).filter(([id]) =>
      id.startsWith('sensor.daikin_altherma_4_')
    ).map(([, e]) => e).find(e =>
      namePattern.test(String(e.attributes?.friendly_name || '')) &&
      Number.isFinite(Number(e.state))
    );
    return match ? Number(match.state) : null;
  };

  const wpSupply = daikinReading(
    ['sensor.daikin_altherma_4_aanvoertemperatuur_warmtewisselaar',
     'sensor.daikin_altherma_4_wp_aanvoer_platenwarmtewisselaar_phe'],
    /WP aanvoer.*platenwarmtewisselaar|leaving water.*PHE/i
  );

  const wpReturn = daikinReading(
    ['sensor.daikin_altherma_4_wp_retour_naar_platenwarmtewisselaar',
     'sensor.daikin_altherma_4_retourwatertemperatuur'],
    /WP retour.*platenwarmtewisselaar|retourwatertemperatuur/i
  );
  const wpSupplyTrend = getTempTrend('wpSupply', wpSupply);
  const wpReturnTrend = getTempTrend('wpReturn', wpReturn);

  // Zelfde trenddriehoekjes voor boiler, buffer, vloer en leidingen.
  // Alleen daadwerkelijke sensors; voorlaaddoelen zijn geen metingen.
  const boilerTopTrend = getTempTrend('boilerTop', boilerTop);
  const boilerMidTrend = getTempTrend('boilerMid', boilerMid);
  const bufferTopTrend = getTempTrend('bufferTop', bufferTop);
  const bufferMidTrend = getTempTrend('bufferMid', bufferMid);
  const bufferBottomTrend = getTempTrend('bufferBottom', bufferBottom);
  const homeSupplyTrend = getTempTrend('homeSupply', homeSupply);
  const homeReturnTrend = getTempTrend('homeReturn', homeReturn);
  const hotWaterTrend = getTempTrend('hotWater', hotWater);
  const coldWaterTrend = getTempTrend('coldWater', coldWater);

  // Kies voor getoonde WP-aanvoer EN historie exact dezelfde entiteit.
  // Als HA een oude entity_id na hernoemen bewaart, zoek ook op friendly_name.
  const wpWantedIds = [
    'sensor.daikin_altherma_4_aanvoerdoeltemperatuur_hoofdzone',
    'sensor.daikin_altherma_4_wp_gewenste_aanvoer_hoofdzone'
  ];
  const wpWantedEntity = wpWantedIds.find(id => {
    const e=states[id];
    return e && Number.isFinite(Number(e.state)) &&
      !['unknown','unavailable',''].includes(String(e.state).toLowerCase());
  }) || Object.entries(states).find(([id,e]) =>
    id.startsWith('sensor.daikin_altherma_4_') &&
    /WP gewenste aanvoer.*hoofdzone/i.test(String(e.attributes?.friendly_name || '')) &&
    Number.isFinite(Number(e.state)) &&
    !['unknown','unavailable',''].includes(String(e.state).toLowerCase())
  )?.[0] || null;
  const wpWanted = wpWantedEntity ? Number(states[wpWantedEntity].state) : null;

  const outside = num(
    'sensor.daikin_altherma_4_buitentemperatuur'
  );
  // Pas de buitentrend bepalen nadat 'outside' is geïnitialiseerd.
  const outsideTrend = getTempTrend('outside', outside);

  const flow = num(
    'sensor.daikin_altherma_4_debiet'
  );

  const pumpPct = num(
    'sensor.daikin_altherma_4_circulatiepompsnelheid'
  );

  const compressor = on(
    'binary_sensor.daikin_altherma_4_compressor'
  );

  // De Arduino geeft deze binary_sensor zelf via MQTT door.
  const preloadRaw = states['binary_sensor.warmtepomp_regeling_buffervoorladen_actief']?.state;
  const preloadOn = preloadRaw === 'on';
  // Tijdsduur huidige voorlaadperiode, afgeleid van de overgang van de aan/uit sensor.
  // Na een Home Assistant-herstart kan de looptijd tijdelijk opnieuw beginnen.
  const preloadChanged = states['binary_sensor.warmtepomp_regeling_buffervoorladen_actief']?.last_changed;
  const preloadMinutes = preloadOn && preloadChanged
    ? Math.max(0, Math.floor((Date.now() - new Date(preloadChanged).getTime()) / 60000)) : null;
  const preloadDuration = preloadMinutes === null ? '--' :
    `${Math.floor(preloadMinutes / 60)}u ${String(preloadMinutes % 60).padStart(2,'0')}m`;
  const daikinOffset = num('sensor.warmtepomp_regeling_daikin_stooklijncorrectie_actueel');
  const daikinDifference = num('number.warmtepomp_regeling_daikin_stooklijn_verschil');
  const preloadPhase = txt('sensor.warmtepomp_regeling_buffervoorladen_actuele_fase') || 'Niet beschikbaar';
  const wwUseDetected = on('binary_sensor.warmtepomp_regeling_ww_verbruik_gedetecteerd');


  const pump = on(
    'binary_sensor.daikin_altherma_4_circulatiepomp'
  );

  const cop = num(
    'sensor.daikin_altherma_4_cop'
  );

  const electric = num(
    'sensor.daikin_altherma_4_opgenomen_vermogen'
  );

  const thermal = num(
    'sensor.daikin_altherma_4_thermisch_vermogen_warmtepomp'
  );

  const wpStatus = txt(
    'sensor.daikin_altherma_4_3_wegklep_functie'
  );

  const daikinMix = txt(
    'sensor.daikin_altherma_4_mengklepstand'
  );

  const status = String(wpStatus).toLowerCase();

  const defrost =
    states['binary_sensor.daikin_altherma_4_ontdooien_actief_discrete_input']?.state === 'on';
  // 1.1.22: lees bestaande ontdooihistorie via Recorder-SQL.
  // SQL levert het laatste echte AAN->UIT-paar (eindtijd + duur).
  // De oude herstelbare sensors blijven terugval bij opschonen van Recorder.
  const sqlEndSeconds = num('sensor.wp_ontdooiing_recorder');
  const sqlEntity = states['sensor.wp_ontdooiing_recorder'];
  const sqlEndMs = sqlEndSeconds === null ? NaN : sqlEndSeconds * 1000;
  const savedEndRaw = states['sensor.wp_ontdooitijd_laatst_bevestigd']?.state;
  const savedEndMs = savedEndRaw && !['unknown','unavailable','none',''].includes(String(savedEndRaw).toLowerCase())
    ? Date.parse(savedEndRaw) : NaN;
  const validDefrostTime = ms =>
    Number.isFinite(ms) && ms > Date.UTC(2020,0,1) && ms <= Date.now() + 60000;
  const sqlValid = validDefrostTime(sqlEndMs);
  const savedValid = validDefrostTime(savedEndMs);
  const preferSql = sqlValid && (!savedValid || sqlEndMs >= savedEndMs);
  const hasDefrostHistory = sqlValid || savedValid;
  const lastDefrostMs = preferSql ? sqlEndMs : savedValid ? savedEndMs : sqlEndMs;
  const minutesSinceDefrost = hasDefrostHistory
    ? Math.max(0, Math.floor((Date.now()-lastDefrostMs)/60000)) : null;
  const ageText = minutesSinceDefrost === null ? 'Wacht op meting' :
    minutesSinceDefrost < 60 ? `${minutesSinceDefrost} min` :
    minutesSinceDefrost < 1440 ? `${Math.floor(minutesSinceDefrost/60)}u ${String(minutesSinceDefrost%60).padStart(2,'0')}m` :
    `${Math.floor(minutesSinceDefrost/1440)}d ${Math.floor((minutesSinceDefrost%1440)/60)}u`;
  const defrostAge = defrost ? 'Nu actief' : ageText;
  const rawSqlDuration = sqlEntity?.attributes?.duur_min;
  const sqlDuration = rawSqlDuration === null || rawSqlDuration === undefined ||
    rawSqlDuration === '' ? null : Number(rawSqlDuration);
  const validSqlDuration = Number.isFinite(sqlDuration) && sqlDuration >= 0 ? sqlDuration : null;
  const savedDuration = num('sensor.wp_ontdooiduur_laatst_bevestigd');
  const lastDefrostDuration = preferSql ? validSqlDuration :
    (savedDuration === null ? validSqlDuration : savedDuration);
  const defrostDurationText = lastDefrostDuration === null ? 'Nog geen meting' :
    `${lastDefrostDuration.toFixed(1).replace('.',',')} min`;


  let mode = 'Onbekend';

  if (
    /tapwater|warmwater|warm water|dhw|boiler|tank heating|sww/.test(status) ||
    status.trim() === 'ww'
  ) {
    mode = 'WW';
  } else if (
    /ruimteverwarming|verwarming|verwarmen|heating|cv|buffer/.test(status)
  ) {
    mode = 'CV';
  }

  // =====================================
  // POSITIES
  // =====================================

  const floorTempX = 600;

  const floorPumpX = 705;
  const floorPumpY = 270;

  const mixX = 830;
  const mixY = 270;

  const bufferX = 1060;
  const bufferRight = 1236;

  const daikinX = 1250;
  const daikinY = 130;

  const pumpX = 1370;
  const pumpY = 130;

  const unitShift = 310;

  // Buffervat:
  // Aanvoer links en rechts: y=270
  // Retour links en rechts: y=580

  const bufferSupplyY = 270;
  const bufferReturnY = 580;

  // Vloerverwarming:
  // De lussen blijven bijna tot onderaan.
  const floorSupplyY = 255;
  const floorLoopBottom = 620;

  // De externe retour is volledig recht.
  const floorReturnY = 580;

  const polar = (x,y,r,a) => ({
    x: x+r*Math.cos(a*Math.PI/180),
    y: y+r*Math.sin(a*Math.PI/180)
  });

  const dv = polar(
    daikinX,daikinY,24,
    mode === 'WW'
      ? 180
      : mode === 'CV'
        ? 90
        : 0
  );

  const mixAngle =
    mixPercent === null
      ? null
      : 90-mixPercent*0.9;

  const mv =
    mixAngle === null
      ? null
      : polar(mixX,mixY,24,mixAngle);

  // Stroomstrepen op de bestaande leidingen, alleen bij actieve pomp.
  const movingPipe = (d,active,stroke) => !active ? '' : `
    <path d="${d}" fill="none" stroke="${stroke}"
      stroke-width="3.2" stroke-linecap="round"
      stroke-dasharray="4 23" opacity=".9" pointer-events="none">
      <animate attributeName="stroke-dashoffset" from="27" to="0"
        dur="1.15s" repeatCount="indefinite"/>
    </path>`;

  // =====================================
  // GESCHATTE DOUCHETIJD
  // =====================================

  let fraction = null;

  if (
    boilerTop !== null &&
    boilerMid !== null
  ) {
    if (boilerTop <= 40) {
      fraction = 0;
    } else if (boilerMid < 40) {
      fraction =
        .5*(boilerTop-40) /
        Math.max(.1,boilerTop-boilerMid);
    } else {
      fraction =
        .5+.5*(boilerMid-40) /
        Math.max(.1,boilerMid-20);
    }

    fraction = clamp(fraction,0,1);
  }

  let shower = '--:--';

  if (fraction !== null) {
    const averageHot =
      (boilerTop+Math.max(40,boilerMid))/2;

    const mixedLitres =
      300*fraction *
      Math.max(0,averageHot-18)/22;

    const sec = Math.floor(
      Math.max(0,mixedLitres/12)*60
    );

    shower =
      `${Math.floor(sec/60)}:` +
      `${String(sec%60).padStart(2,'0')}`;
  }

  // =====================================
  // TEMPERATUURKLEUREN
  // =====================================

  const stops = [
    [15,[93,207,255]],
    [20,[37,143,240]],
    [25,[25,75,186]],
    [28,[128,67,147]],
    [30,[200,78,119]],
    [32,[238,107,117]],
    [35,[239,63,72]],
    [40,[232,40,56]],
    [45,[175,18,35]],
    [55,[112,5,19]],
    [70,[80,0,12]]
  ];

  const color = t => {
    if (t === null) return '#64748b';

    if (t <= stops[0][0])
      return 'rgb(93,207,255)';

    for (let i=1;i<stops.length;i++) {
      const a=stops[i-1];
      const b=stops[i];

      if (t<=b[0]) {
        const k=clamp(
          (t-a[0])/(b[0]-a[0]),0,1
        );

        const rgb=a[1].map((v,j)=>
          Math.round(v+(b[1][j]-v)*k));

        return `rgb(${rgb.join(',')})`;
      }
    }

    return 'rgb(80,0,12)';
  };

  // History v2: gebruik een echte listener op de button-card.
  // Inline SVG-onclick en native SVG-links worden niet in iedere
  // Companion-app/WebView betrouwbaar uitgevoerd.
  const historyTargets = [];
  const historyHit = (x,y,w,h,id,label='') => {
    if (!id || !states[id]) return '';
    historyTargets.push({x,y,w,h,id,label:label || id});
    return '';
  };

  // De button-card blijft bij update_timer bestaan. Installeer de
  // listener daarom eenmaal; nieuwe SVG-rects worden via het
  // eventpad automatisch herkend na iedere hertekening.
  const historyCard = this;

  // Sta native knijpzoom toe in mobiele browsers/WebViews die de
  // viewportinstelling respecteren. De zoomknoppen hieronder zijn
  // de betrouwbare terugval voor de Companion-app.
  const viewportMeta = typeof document !== 'undefined'
    ? document.querySelector('meta[name="viewport"]') : null;
  if (viewportMeta && !historyCard.__wpViewportZoomV6) {
    const parts = String(viewportMeta.content || '')
      .split(',')
      .map(part => part.trim())
      .filter(part =>
        !/^user-scalable\s*=/i.test(part) &&
        !/^maximum-scale\s*=/i.test(part)
      );
    parts.push('maximum-scale=5', 'user-scalable=yes');
    viewportMeta.content = parts.join(', ');
    historyCard.__wpViewportZoomV6 = true;
  }

  // Stable tap handling: select the entity at pointerdown and carry
  // only its ID across the one-second SVG refresh. A release must be
  // a short, stationary gesture; scrolling and pinching never open a popup.
  if (historyCard?.__wpInteractionClickV6) {
    historyCard.removeEventListener('click', historyCard.__wpInteractionClickV6, true);
    delete historyCard.__wpInteractionClickV6;
  }
  if (historyCard?.__wpHistoryClickV3) {
    historyCard.removeEventListener('click', historyCard.__wpHistoryClickV3, true);
    delete historyCard.__wpHistoryClickV3;
  }
  if (historyCard && typeof historyCard.addEventListener === 'function' && !historyCard.__wpTapV37) {
    const resolveTarget = event => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
      const zoom = path.find(node=>node?.dataset?.zoomAction);
      if(zoom) return {kind:'zoom',id:zoom.dataset.zoomAction};
      const direct = path.find(node=>node?.dataset?.moreInfoId);
      if(direct) return {kind:'entity',id:direct.dataset.moreInfoId};
      const hit = path.find(node=>node?.dataset?.historyId && node?.ownerSVGElement);
      const svg = hit?.ownerSVGElement || path.find(node=>node?.tagName?.toLowerCase()==='svg' && node.querySelector?.('.history-touch-targets'));
      const overlay = svg?.querySelector('.history-touch-targets');
      if(!svg || !overlay) return null;
      const matrix = svg.getScreenCTM();
      if(!matrix) return hit?{kind:'entity',id:hit.dataset.historyId}:null;
      let xy;
      try {
        const point=svg.createSVGPoint();
        point.x=event.clientX; point.y=event.clientY;
        xy=point.matrixTransform(matrix.inverse());
      } catch(e) {return hit?{kind:'entity',id:hit.dataset.historyId}:null;}
      let best=null,score=Infinity;
      for(const rect of overlay.querySelectorAll('rect[data-history-id]')){
        const box=rect.getBBox();
        if(xy.x<box.x || xy.x>box.x+box.width || xy.y<box.y || xy.y>box.y+box.height) continue;
        const d=rect.dataset,x=Number(d.sourceX),y=Number(d.sourceY),w=Number(d.sourceW),h=Number(d.sourceH);
        const dx=Math.max(x-xy.x,0,xy.x-(x+w)),dy=Math.max(y-xy.y,0,xy.y-(y+h));
        // Prefer a real visible control over another control's padded edge,
        // and then prefer the nearest center.
        const distance=Math.hypot(dx,dy)*10000+Math.hypot(x+w/2-xy.x,y+h/2-xy.y);
        if(distance<score){score=distance;best=rect;}
      }
      return best?{kind:'entity',id:best.dataset.historyId}:null;
    };
    const activate = target => {
      if(target.kind==='zoom'){
        const current=clamp(Number(historyCard.__wpSchemaZoomV6||1),.75,2.5);
        historyCard.__wpSchemaZoomV6=target.id==='in'?Math.min(2.5,current+.25):target.id==='out'?Math.max(.75,current-.25):1;
        if(typeof historyCard.requestUpdate==='function')historyCard.requestUpdate();
        return;
      }
      if(target.id)historyCard.dispatchEvent(new CustomEvent('hass-more-info',{
        detail:{entityId:target.id},bubbles:true,composed:true
      }));
    };
    let gesture=null,lastTap=null;
    const onDown=event=>{
      if(event.isPrimary===false || (event.button!==undefined && event.button!==0))return;
      const target=resolveTarget(event);
      if(!target)return;
      if(gesture)gesture.cleanup();
      // Window/document listeners survive replacement of the pressed SVG
      // and also catch release when a touch pointer loses implicit capture.
      const doc=historyCard.ownerDocument||document;
      const x=event.clientX,y=event.clientY,pid=event.pointerId,time=Date.now();
      const g={target,pid,x,y,time,cancelled:false,cleanup:null};
      const cleanup=()=>{
        doc.removeEventListener('pointermove',onMove,true);
        doc.removeEventListener('pointerup',onUp,true);
        doc.removeEventListener('pointercancel',onCancel,true);
        doc.removeEventListener('pointerdown',onSecond,true);
        clearTimeout(g.expiry);
        if(gesture===g)gesture=null;
      };
      const onMove=e=>{
        if(e.pointerId===pid && Math.hypot(e.clientX-x,e.clientY-y)>14)g.cancelled=true;
      };
      const onCancel=e=>{if(e.pointerId===pid)cleanup();};
      const onSecond=e=>{if(e.pointerId!==pid){g.cancelled=true;cleanup();}};
      const onUp=e=>{
        if(e.pointerId!==pid)return;
        const valid=!g.cancelled && Date.now()-time<1500 && Math.hypot(e.clientX-x,e.clientY-y)<=14;
        cleanup();
        if(!valid)return;
        e.preventDefault();
        e.stopImmediatePropagation();
        lastTap={x:e.clientX,y:e.clientY,until:Date.now()+850};
        activate(target);
      };
      g.cleanup=cleanup;
      gesture=g;
      doc.addEventListener('pointermove',onMove,{capture:true,passive:true});
      doc.addEventListener('pointerup',onUp,{capture:true,passive:false});
      doc.addEventListener('pointercancel',onCancel,true);
      doc.addEventListener('pointerdown',onSecond,true);
      g.expiry=setTimeout(cleanup,1800);
    };
    const onClick=event=>{
      // Suppress the synthetic click following a successful touch/pointer release.
      if(lastTap && Date.now()<lastTap.until && Math.hypot(event.clientX-lastTap.x,event.clientY-lastTap.y)<24){
        event.preventDefault();event.stopImmediatePropagation();lastTap=null;return;
      }
      const target=resolveTarget(event);
      if(!target)return;
      event.preventDefault();event.stopImmediatePropagation();activate(target);
    };
    historyCard.addEventListener('pointerdown',onDown,true);
    historyCard.addEventListener('click',onClick,true);
    historyCard.__wpTapV37={onDown,onClick};
  }

  const schemaZoom = clamp(
    Number(historyCard?.__wpSchemaZoomV6 || 1), 0.75, 2.5
  );

  const historyOverlay = () => {
    const touchScreen = typeof window !== 'undefined' && (
      (window.matchMedia && window.matchMedia('(any-pointer: coarse)').matches) ||
      window.innerWidth < 720
    );
    const rectangles = historyTargets.map(t => {
      // At least roughly 44 CSS pixels on the narrow 1050px SVG,
      // without the large ambiguous overlap of the old hit areas.
      const hitWidth = touchScreen ? Math.max(t.w,108) : t.w;
      const hitHeight = touchScreen ? Math.max(t.h,76) : t.h;
      const hitX = t.x + (t.w-hitWidth)/2;
      const hitY = t.y + (t.h-hitHeight)/2;
      return `<rect x="${hitX}" y="${hitY}"
        width="${hitWidth}" height="${hitHeight}"
        data-history-id="${safe(t.id)}"
        data-source-x="${t.x}" data-source-y="${t.y}"
        data-source-w="${t.w}" data-source-h="${t.h}"
        fill="#ffffff" fill-opacity="0.001" stroke="none"
        style="cursor:pointer;pointer-events:all;touch-action:manipulation"/>`;
    });
    return `<g class="history-touch-targets">${rectangles.join('')}</g>`;
  };
  const existingEntity = (...ids) => ids.find(id => states[id]) || null;



  // =====================================
  // SVG-TEKENFUNCTIES
  // =====================================

  // Breedteschatting voor gecentreerde SVG-tekst.
  const temperatureTextWidth = (value,fontSize) => {
    const widths = {' ':0.32, ',':0.30, '.':0.30, '/':0.36,
                    '°':0.48, 'C':0.68, '-':0.38};
    return [...String(value)].reduce((w,c) =>
      w + (widths[c] ?? (/[0-9]/.test(c) ? 0.59 : 0.57)),0) * fontSize;
  };

  // Uniforme trenddriehoekjes: overal dezelfde stijl, links van de
  // temperatuur, met de onderzijde gelijk aan de cijferbasislijn.
  // De visuele hoogte wordt begrensd op 14 px; dat is exact de maat
  // die in het buffervat bij de bovenste twee waarden goed bevalt.
  const trendTriangle = (x,baseline,direction,height=14,color=null) => {
    if (direction !== 'up' && direction !== 'down') return '';
    const width = height * 0.82;
    const top = baseline - height;
    const points = direction === 'up'
      ? `${x},${baseline} ${x + width/2},${top} ${x + width},${baseline}`
      : `${x},${top} ${x + width/2},${baseline} ${x + width},${top}`;
    const fill = color || (direction === 'up' ? '#ffb3b3' : '#9fe4ff');
    return `<polygon points="${points}"
      fill="${fill}" stroke="#f2f7ff" stroke-opacity="0.24"
      stroke-width="0.6" style="pointer-events:none"/>`;
  };

  const trendBeforeText = (x,baseline,direction,value,fontSize=16,color=null) => {
    if (direction !== 'up' && direction !== 'down') return '';
    const triangleHeight = Math.min(fontSize, 14);
    const triangleWidth = triangleHeight * 0.82;
    const gap = Math.max(2, Math.round(fontSize * 0.24));
    const left = x - (temperatureTextWidth(value,fontSize) / 2) - gap - triangleWidth;
    return trendTriangle(left, baseline, direction, triangleHeight, color);
  };

  const pipeBox = (x,y,value,kind='hot',trend=null) => {
    const c = {
      hot:['#8f3b2a','#ffb18a'],
      cold:['#1f4f7a','#87ceff'],
      mix:['#7d6323','#ffd27a']
    }[kind];

    return `
      <g transform="translate(${x-50} ${y-17})">
        <rect
          width="100" height="34"
          rx="10"
          fill="${c[0]}"
          stroke="${c[1]}"
          stroke-width="2"/>

        <text
          x="${trend ? 56 : 50}" y="23"
          text-anchor="middle"
          font-size="16"
          font-weight="bold"
          fill="#fff">
          ${safe(value)}
        </text>
        ${trendBeforeText(trend ? 56 : 50,23,trend,value,16)}
      </g>`;
  };

  const inside = (x,y,label,value,trend=null) => `
    <text
      x="${x}" y="${y}"
      text-anchor="middle"
      class="inside"
      style="font-size:13px">
      ${safe(label)}
    </text>

    <text
      x="${x}" y="${y+23}"
      text-anchor="middle"
      class="inside"
      style="font-size:16px; font-weight:700">
      ${safe(value)}
    </text>
    ${trendBeforeText(x,y+23,trend,value,16)}
  `;

  // Bij actief voorladen: actuele temperatuur en doel naast elkaar.
  // De doelwaarde staat geel, en ontbreekt volledig buiten voorladen.
  const insideBuffer = (x,y,label,actual,goal,trend=null) => {
    if (!preloadOn || goal === null) {
      return inside(x,y,label,`${fmt(actual)} °C`,trend);
    }
    return `
      <text x="${x}" y="${y}" text-anchor="middle"
            class="inside" style="font-size:13px">${safe(label)}</text>
      <text x="${x}" y="${y+23}" text-anchor="middle"
            class="inside" style="font-size:14px;font-weight:700">
        <tspan fill="#ffffff">${safe(fmt(actual))}</tspan>
        <tspan fill="#cbd9e7"> / </tspan>
        <tspan fill="#ffdc91">${safe(fmt(goal))} °C</tspan>
      </text>
      ${trendBeforeText(x,y+23,trend,
         `${fmt(actual)} / ${fmt(goal)} °C`,14)}
      <text x="${x}" y="${y+39}" text-anchor="middle"
            fill="#ffdc91" style="font-size:10px">actueel / voorlaaddoel</text>
    `;
  };

  const tank = (x,gradient) => `
    <rect
      x="${x}" y="232"
      width="176" height="410"
      rx="39"
      fill="url(#metal)"/>

    <rect
      x="${x+12}" y="244"
      width="152" height="386"
      rx="29"
      fill="url(#${gradient})"
      stroke="#eaf4ff"
      stroke-width="3"/>

    <path
      d="M${x+26} 258 V615"
      stroke="#fff"
      opacity=".18"
      stroke-width="9"
      stroke-linecap="round"/>
  `;

  // Kleine, zelfstandige vectorpictogrammen voor de informatievakken.
  // Coördinaten zijn lokaal in een 24x24 raster; geen externe iconen nodig.
  const copIconHref = './asset_a707941fac2379dd.png';
  const diagIcon = (x,y,kind,color='#90bde0') => {
    if (kind === 'cop') {
      return `<image href="${copIconHref}" x="${x-4}" y="${y-2}" width="32" height="32" preserveAspectRatio="xMidYMid meet" opacity="0.96"/>`;
    }
    const shapes = {
      trend: '<path d="M3 17L9 11l4 4 8-10"/><path d="M16 5h5v5"/>',
      cycle: '<path d="M20 8A8 8 0 0 0 6 6L4 8"/><path d="M4 3v5h5"/><path d="M4 16a8 8 0 0 0 14 2l2-2"/><path d="M20 21v-5h-5"/>',
      frost: '<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17"/><path d="M9 4l3 3 3-3M9 20l3-3 3 3"/>',
      gauge: '<path d="M4 18a9 9 0 1 1 16 0"/><path d="M12 16l4-5"/><circle cx="12" cy="16" r="1" fill="currentColor" stroke="none"/>',
      bolt: '<path d="M13 2 5 13h7l-1 9 8-12h-7z"/>',
      solar: '<circle cx="9" cy="7" r="3"/><path d="M9 1v2M9 11v2M3 7H1M17 7h-2M4 2l1.5 1.5M14 12l-1.5-1.5M14 2l-1.5 1.5"/><path d="M4 16h15l2 5H2zM6 16l-1 5M17 16l1 5M4 19h15"/>',
      heat: '<path d="M7 19c-5-4 5-6 0-12M12 19c-5-4 5-6 0-12M17 19c-5-4 5-6 0-12"/>',
      home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
      droplet: '<path d="M12 2C8 9 5 12 5 16a7 7 0 0 0 14 0c0-4-3-7-7-14z"/>'
    };
    return `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" opacity="0.92">${shapes[kind] || ''}</g>`;
  };

  const metric = (x,y,w,label,value,accent,iconKind=null) => `
    <rect
      x="${x}" y="${y}"
      width="${w}" height="100"
      rx="11"
      fill="#203047"
      stroke="#344d69"/>

    <text
      x="${x+12}" y="${y+27}"
      class="small">
      ${safe(label)}
    </text>

    <text
      x="${x+12}" y="${y+67}"
      font-size="20"
      font-weight="bold"
      fill="${accent}">
      ${safe(value)}
    </text>
    ${iconKind ? diagIcon(x+w-35,y+12,iconKind,accent) : ''}
  `;

  // =====================================
  // VLOERVERWARMINGSLUSSEN
  // =====================================

  // 25 horizontale stukken.
  // De laatste lus ligt op y=620.
  // De aansluiting gaat binnen het vak
  // terug naar y=580, zodat de retour
  // buiten het vak kaarsrecht loopt.

  const loopCount = 25;
  const loopTop = 255;
  const loopBottom = 620;

  const loopStep =
    (loopBottom-loopTop)/(loopCount-1);

  let floorMeander = 'M540 255';

  for (let i=0;i<loopCount;i++) {
    floorMeander +=
      ` H${i%2===0 ? 382 : 518}`;

    if (i<loopCount-1) {
      floorMeander +=
        ` V${(
          loopTop+(i+1)*loopStep
        ).toFixed(2)}`;
    }
  }

  // Laatste bocht uitsluitend binnen
  // het vloerverwarmingsvak.
  floorMeander += ' H530 V580 H540';

  // =====================================
  // ANIMATIES
  // =====================================

  // Actuele lokale tijd van het apparaat waarop het dashboard draait.
  const digitalClock = new Date().toLocaleTimeString('nl-NL', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false
  });

  const now = Date.now()/1000;

  const fanAngle = (now%2)*180;
  const pumpAngle = (now%1.3)/1.3*360;
  const floorAngle = (now%1.6)/1.6*360;

  const fanBlades =
    [0,60,120,180,240,300].map(a=>`
      <path
        d="M1417 345
           C1421 312 1448 292 1470 303
           C1463 330 1438 350 1417 352 Z"
        transform="rotate(${a} 1417 348)"
        fill="#bbcee2"
        stroke="#7b92ac"
        stroke-width="1.5"/>
    `).join('');

  const blades = (x,y) =>
    [0,120,240].map(a=>`
      <path
        d="M${x} ${y-2}
           Q${x-6} ${y-18}
            ${x+9} ${y-15}
           Q${x+11} ${y-5}
            ${x} ${y+2} Z"
        transform="rotate(${a} ${x} ${y})"
        fill="#d9ecff"/>
    `).join('');

  const pumpSVG = (
    x,y,r,running,angle,duration
  ) => `
    <circle
      cx="${x}" cy="${y}"
      r="${r}"
      fill="#38526d"
      stroke="${running
        ? '#35d6a4'
        : '#71819a'}"
      stroke-width="4"/>

    <g>
      ${running ? `
        <animateTransform
          attributeName="transform"
          type="rotate"
          from="${angle} ${x} ${y}"
          to="${angle+360} ${x} ${y}"
          dur="${duration}s"
          repeatCount="indefinite"/>
      ` : ''}

      ${blades(x,y)}
    </g>

    <circle
      cx="${x}" cy="${y}"
      r="5"
      fill="#e1f1ff"/>
  `;

  // =====================================
  // SYMMETRISCHE SNEEUWVLOK
  // =====================================

  const snowArms =
    [0,60,120,180,240,300].map(a=>`
      <g transform="rotate(${a})">
        <path
          d="M0 0 V-18
             M-5 -12 L0 -17 L5 -12
             M-4 -8 L0 -12 L4 -8"
          fill="none"
          stroke-linecap="round"
          stroke-linejoin="round"/>
      </g>
    `).join('');

  // =====================================
  // VOLLEDIGE INSTALLATIETEKENING
  // =====================================

  return `
  <div style="
    width:100%;
    color:#eaf3ff;
    font-family:inherit;
    touch-action:pan-x pan-y pinch-zoom;
  ">

  <style>
    .wp-zoom-controls {
      position: sticky;
      left: 14px;
      top: 14px;
      z-index: 60;
      width: max-content;
      height: 0;
      display: flex;
      align-items: center;
      gap: 5px;
      transform: translateY(12px);
      filter: drop-shadow(0 3px 8px rgba(0,0,0,.42));
    }
    .wp-zoom-controls button,
    .wp-zoom-controls span {
      height: 42px;
      box-sizing: border-box;
      border: 1px solid #4b6683;
      background: #1b2b40;
      color: #eef7ff;
      font: 700 19px/1 Arial, sans-serif;
    }
    .wp-zoom-controls button {
      min-width: 44px;
      border-radius: 11px;
      padding: 0 11px;
      cursor: pointer;
      touch-action: manipulation;
    }
    .wp-zoom-controls span {
      min-width: 66px;
      border-radius: 10px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
      color: #ffd166;
    }
  </style>

  <div class="wp-zoom-controls" aria-label="Dashboardzoom">
    <button type="button" data-zoom-action="out" aria-label="Uitzoomen">−</button>
    <span>${Math.round(schemaZoom*100)}%</span>
    <button type="button" data-zoom-action="in" aria-label="Inzoomen">+</button>
    <button type="button" data-zoom-action="reset" aria-label="Zoom herstellen">↺</button>
  </div>

  <svg
    viewBox="0 50 1950 955"
    xmlns="http://www.w3.org/2000/svg"
    style="
      display:block;
      width:${schemaZoom*100}%;
      min-width:${1100*schemaZoom}px;
      max-width:none;
      height:auto;
      touch-action:pan-x pan-y pinch-zoom;
    ">

    <defs>
      <linearGradient id="metal" x1="0" x2="1">
        <stop offset="0" stop-color="#66778f"/>
        <stop offset=".17" stop-color="#eaf3ff"/>
        <stop offset=".48" stop-color="#91a4bb"/>
        <stop offset=".78" stop-color="#dce8f7"/>
        <stop offset="1" stop-color="#52627a"/>
      </linearGradient>

      <linearGradient
        id="boilerFill"
        x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%"
          stop-color="${color(boilerTop)}"/>
        <stop offset="25%"
          stop-color="${color(avg(boilerTop,boilerMid))}"/>
        <stop offset="50%"
          stop-color="${color(boilerMid)}"/>
        <stop offset="75%"
          stop-color="${color(avg(boilerMid,20))}"/>
        <stop offset="100%"
          stop-color="${color(20)}"/>
      </linearGradient>

      <linearGradient
        id="bufferFill"
        x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%"
          stop-color="${color(bufferTop)}"/>
        <stop offset="25%"
          stop-color="${color(avg(bufferTop,bufferMid))}"/>
        <stop offset="50%"
          stop-color="${color(bufferMid)}"/>
        <stop offset="75%"
          stop-color="${color(avg(bufferMid,bufferBottom))}"/>
        <stop offset="100%"
          stop-color="${color(bufferBottom)}"/>
      </linearGradient>

      <radialGradient id="fanBG">
        <stop offset="0" stop-color="#263b50"/>
        <stop offset="1" stop-color="#081321"/>
      </radialGradient>

      <filter
        id="snowGlow"
        x="-100%" y="-100%"
        width="300%" height="300%">
        <feGaussianBlur
          stdDeviation="4"
          result="blur"/>
        <feMerge>
          <feMergeNode in="blur"/>
          <feMergeNode in="SourceGraphic"/>
        </feMerge>
      </filter>

      <style>
        .small {
          fill:#b4c6da;
          font-size:14px;
        }

        .inside {
          fill:#fff;
          font-size:13px;
          stroke:#142030;
          stroke-width:3;
          paint-order:stroke;
        }

        .hot {
          fill:none;
          stroke:#ed7850;
          stroke-width:9;
          stroke-linecap:round;
          stroke-linejoin:round;
        }

        .cold {
          fill:none;
          stroke:#399cf2;
          stroke-width:9;
          stroke-linecap:round;
          stroke-linejoin:round;
        }

        .mix {
          fill:none;
          stroke:#ebbb55;
          stroke-width:9;
          stroke-linecap:round;
          stroke-linejoin:round;
        }

        .valve {
          fill:#37506a;
          stroke:#b5d2ed;
          stroke-width:3;
        }

        @keyframes snowPulse {
          0%,100% {opacity:.65;}
          50% {opacity:1;}
        }

        .snow-pulse {
          animation:
            snowPulse 1.8s ease-in-out infinite;
        }
      </style>
    </defs>

    <!-- ==================================
         DAIKIN AANVOER
    =================================== -->

    <path
      d="M1590 265 H1420 V130 H1280"
      class="hot"/>

    <!-- Boiler aanvoer -->
    <path
      d="M1220 130 H310 V480 H256"
      class="hot"/>

    <!-- Buffer aanvoer rechterzijde -->
    <path
      d="M1250 160 V270 H1236"
      class="hot"/>

    <!-- Buffer aanvoer linkerzijde -->
    <path
      d="M1060 270 H860"
      class="hot"/>

    <!-- Gemengde aanvoer vloer -->
    <path
      d="M800 270 H540"
      class="mix"/>

    <!-- Aansluiting vloermeander -->
    <path
      d="M540 270 V255"
      class="mix"/>

    <!-- Warmtapwater -->
    <path
      d="M168 232 V194 H25"
      class="hot"/>

    <!-- Koudtapwater -->
    <path
      d="M35 680 H168 V642"
      class="cold"/>

    <!-- ==================================
         BOILERRETOUR
    =================================== -->

    <path
      d="M256 590 H310 V744"
      class="cold"/>

    <!-- Hoofdretour Daikin -->
    <path
      d="M310 744 H1420 V450 H1590"
      class="cold"/>

    <!-- Bufferretour rechterzijde -->
    <path
      d="M1250 744 V580 H1236"
      class="cold"/>

    <!-- ==================================
         VLOERVERWARMING RETOUR
         VOLLEDIG RECHTE LIJN
         OP Y=580
    =================================== -->

    <path
      d="M540 580 H1060"
      class="cold"/>

    <!-- Retouraftakking mengklep -->
    <path
      d="M830 580 V300"
      class="cold"/>

    <!-- Stroming: subtiele bewegende strepen op bestaande leidingen -->
    ${movingPipe('M1590 265 H1420 V130 H1280',pump,'#ffe1bb')}
    <!-- Retourtak naar Daikin: CV begint bij buffer, WW bij boiler. -->
    ${movingPipe('M1250 744 H1420 V450 H1590',pump && mode === 'CV','#a6dcff')}
    ${movingPipe('M310 744 H1420 V450 H1590',pump && mode === 'WW','#a6dcff')}
    ${movingPipe('M1220 130 H310 V480 H256',pump && mode === 'WW','#ffe1bb')}
    ${movingPipe('M256 590 H310 V744',pump && mode === 'WW','#a6dcff')}
    ${movingPipe('M1250 160 V270 H1236',pump && mode === 'CV','#ffe1bb')}
    <!-- Vanuit buffervat naar hoofdretour; niet richting buffervat. -->
    ${movingPipe('M1236 580 H1250 V744',pump && mode === 'CV','#a6dcff')}
    ${movingPipe('M1060 270 H860',floorPump,'#ffe1bb')}
    ${movingPipe('M800 270 H540 V255',floorPump,'#fff0a8')}
    <!-- Vloerretour: water stroomt vanaf de vloer (links) naar het buffervat (rechts). -->
    ${movingPipe('M540 580 H1060',floorPump,'#a6dcff')}
    ${movingPipe('M830 580 V300',floorPump,'#a6dcff')}

    <!-- Alarm verschijnt uitsluitend bij een actieve storing -->
    ${faultActive ? `
      <g transform="translate(650 645)" style="cursor:pointer"
         data-more-info-id="sensor.warmtepomp_regeling_storingsoorzaak">
        <rect width="395" height="64" rx="12"
          fill="${faultSerious ? '#802d32' : '#835216'}"
          stroke="${faultSerious ? '#ff7777' : '#ffc766'}" stroke-width="3"/>
        <path d="M27 12 L43 41 H11 Z" fill="none" stroke="#fff0cb" stroke-width="3"/>
        <text x="27" y="36" text-anchor="middle" font-size="19" font-weight="bold" fill="#ffffff">!</text>
        <text x="58" y="25" font-size="17" font-weight="bold" fill="#ffffff">${faultSerious ? 'STORING' : 'WAARSCHUWING'}</text>
        <text x="58" y="47" font-size="14" fill="#ffffff">${safe(faultShort)}</text>
      </g>` : ''}

    <!-- ==================================
         BOILER
    =================================== -->

    ${tank(80,'boilerFill')}

    ${inside(
      168,290,
      'Boven',
      `${fmt(boilerTop)} °C`,
      boilerTopTrend
    )}

    ${inside(
      168,465,
      'Midden',
      `${fmt(boilerMid)} °C`,
      boilerMidTrend
    )}

    <text
      x="168" y="339"
      text-anchor="middle"
      font-size="12"
      fill="#fff">
      Nog ongeveer
    </text>

    <text
      x="168" y="373"
      text-anchor="middle"
      font-size="28"
      font-weight="bold"
      fill="#fff">
      ${shower}
    </text>

    <text
      x="168" y="390"
      text-anchor="middle"
      font-size="11"
      fill="#fff">
      min:sec douchen
    </text>

    <!-- Douchekop alleen zichtbaar bij door HA herkend WW-verbruik. -->
    ${wwUseDetected ? `
      <g transform="translate(255 329)" pointer-events="none">
        <circle r="34" fill="#19354e" stroke="#69d9ff" stroke-width="2.5"/>
        <path d="M-19 -9 Q-19 -28 0 -28 Q18 -28 18 -9" fill="none" stroke="#c5f1ff" stroke-width="4" stroke-linecap="round"/>
        <path d="M4 -10 L27 -10" stroke="#c5f1ff" stroke-width="4" stroke-linecap="round"/>
        <path d="M15 -11 Q31 -11 31 2" fill="none" stroke="#c5f1ff" stroke-width="5" stroke-linecap="round"/>
        <path d="M14 11 L10 19 M22 12 L20 22 M30 11 L31 20" stroke="#69d9ff" stroke-width="3" stroke-linecap="round"/>
        <circle cx="-24" cy="-26" r="5" fill="#69d9ff"/>
      </g>` : ''}

    <!-- ==================================
         VLOERVERWARMING
    =================================== -->

    <text
      x="450" y="217"
      text-anchor="middle"
      class="small">
      Vloerverwarming
    </text>

    <rect
      x="360" y="232"
      width="180" height="410"
      rx="16"
      fill="#203047"
      stroke="#95adc9"
      stroke-width="2"/>

    <!-- 25 lussen tot bijna onderaan.
         Retour komt BINNEN het vak
         terug naar y=580. -->

    <path
      d="${floorMeander}"
      fill="none"
      stroke="#e8b85f"
      stroke-width="4"
      stroke-linecap="round"
      stroke-linejoin="round"/>

    <!-- ==================================
         WOONKAMERTEMPERATUREN
    =================================== -->

    <rect
      x="390" y="365"
      width="120" height="84"
      rx="12"
      fill="#17283c"
      stroke="#8fa8c5"
      stroke-width="2"/>

    <text
      x="450" y="391"
      text-anchor="middle"
      font-size="12"
      fill="#c9d7e8">
      Woonkamer
    </text>

    <text
      x="402" y="413"
      font-size="11"
      fill="#b5c8dd">
      Huidig
    </text>

    <text
      x="499" y="413"
      text-anchor="end"
      font-size="15"
      font-weight="bold"
      fill="#fff">
      ${fmt(roomCurrent)} °C
    </text>

    <text
      x="402" y="438"
      font-size="11"
      fill="#b5c8dd">
      Gevraagd
    </text>

    <text
      x="499" y="438"
      text-anchor="end"
      font-size="15"
      font-weight="bold"
      fill="#ffdc91">
      ${fmt(roomTarget)} °C
    </text>


    <!-- ==================================
         CIRCULATIEPOMP VLOER
    =================================== -->

    ${pumpSVG(
      floorPumpX,
      floorPumpY,
      27,
      floorPump,
      floorAngle,
      1.6
    )}

    <!-- Kleine zandloper boven de vloerpomp;
         alleen zichtbaar tijdens de wachttijd. -->
    ${pumpWaiting ? `
      <g transform="translate(${floorPumpX} ${floorPumpY-56})">
        <circle
          cx="0" cy="0" r="18"
          fill="#1a2738"
          stroke="#ffd166"
          stroke-width="2.8"/>

        <g
          stroke="#ffe39a"
          stroke-width="2.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          fill="none">
          <path d="M-8 -11 H8 M-8 11 H8
                   M-6 -9 C-6 -4 6 -4 6 0
                   C6 4 -6 4 -6 9"/>
          <path d="M-6 -9 L6 9 M6 -9 L-6 9"
                stroke-width="1.9" opacity=".8"/>
        </g>

        <path d="M-4 -6.5 L4 -6.5 L0 -1.5 Z"
              fill="#ffe39a"/>
        <path d="M-5 7 L5 7 L0 1.5 Z"
              fill="#ffbf47"/>
      </g>
    ` : ''}

    <rect
      x="662" y="308"
      width="86" height="29"
      rx="10"
      fill="${floorPump
        ? '#1d6e73'
        : '#37475e'}"
      stroke="#b7cee5"
      stroke-width="1.5"/>

    <text
      x="705" y="328"
      text-anchor="middle"
      font-size="14"
      font-weight="bold"
      fill="#fff">
      ${floorPump ? 'AAN' : 'UIT'}
    </text>

    <!-- ==================================
         ARDUINO 3-WEGKLEP
    =================================== -->

    <circle
      cx="830" cy="270"
      r="30"
      class="valve"/>

    ${mv === null ? `
      <line
        x1="830" y1="270"
        x2="830" y2="294"
        stroke="#94a3b8"
        stroke-width="7"
        stroke-linecap="round"/>
    ` : `
      <line
        x1="830" y1="270"
        x2="${mv.x}" y2="${mv.y}"
        stroke="#fff4b5"
        stroke-width="7"
        stroke-linecap="round"/>
    `}

    <circle
      cx="830" cy="270"
      r="4"
      fill="#fff4b5"/>

    <!-- Kleppercentage -->
    <rect
      x="791" y="307"
      width="78" height="30"
      rx="10"
      fill="#1d6e73"
      stroke="#b7cee5"
      stroke-width="1.5"/>

    <text
      x="830" y="328"
      text-anchor="middle"
      font-size="17"
      font-weight="bold"
      fill="#fff">
      ${mixPercent === null
        ? '--%'
        : `${fmt(mixPercent,0)}%`}
    </text>

    <!-- ==================================
         BUFFERVAT / VOORLADEN
    =================================== -->

    ${tank(bufferX,'bufferFill')}


    ${insideBuffer(1148,290,'Boven',bufferTop,preloadTopGoal,bufferTopTrend)}

    ${insideBuffer(1148,435,'Midden',bufferMid,preloadMidGoal,bufferMidTrend)}


    ${inside(
      1148,570,
      'Onder',
      `${fmt(bufferBottom)} °C`,
      bufferBottomTrend
    )}

    <!-- ==================================
         DAIKIN 3-WEGKLEP
    =================================== -->

    <circle
      cx="1250" cy="130"
      r="30"
      class="valve"/>

    <line
      x1="1250" y1="130"
      x2="${dv.x}" y2="${dv.y}"
      stroke="${mode === 'Onbekend'
        ? '#94a3b8'
        : '#fff4b5'}"
      stroke-width="7"
      stroke-linecap="round"/>

    <circle
      cx="1250" cy="130"
      r="4"
      fill="#fff4b5"/>

    <rect
      x="1211" y="167"
      width="78" height="30"
      rx="10"
      fill="${mode === 'WW'
        ? '#8f3b2a'
        : mode === 'CV'
          ? '#1d6e73'
          : '#37475e'}"
      stroke="#b7cee5"
      stroke-width="1.5"/>

    <text
      x="1250" y="188"
      text-anchor="middle"
      font-size="17"
      font-weight="bold"
      fill="#fff">
      ${mode}
    </text>

    <!-- Gewenste Daikin aanvoer; historieklikvlak over titel en temperatuur -->
    <text
      x="1250" y="64"
      text-anchor="middle"
      class="small">
      Gewenste aanvoer
    </text>

    <text
      x="1250" y="91"
      text-anchor="middle"
      font-size="22"
      font-weight="bold"
      fill="#ffdc91">
      ${fmt(wpWanted)} °C
    </text>

    <!-- ==================================
         DAIKIN BUITENUNIT
    =================================== -->

    <g transform="translate(${unitShift} 0)">

      <rect
        x="1280" y="235"
        width="309" height="248"
        rx="17"
        fill="url(#metal)"
        stroke="#e4edfa"
        stroke-width="2"/>

      <rect
        x="1298" y="251"
        width="222" height="211"
        rx="12"
        fill="#263a50"/>

      <!-- Ventilatoropening -->
      <circle
        cx="1417" cy="348"
        r="78"
        fill="url(#fanBG)"
        stroke="#71859d"
        stroke-width="6"/>

      <!-- Ventilator -->
      <g>
        ${compressor ? `
          <animateTransform
            attributeName="transform"
            type="rotate"
            from="${fanAngle} 1417 348"
            to="${fanAngle+360} 1417 348"
            dur="2s"
            repeatCount="indefinite"/>
        ` : ''}

        ${fanBlades}

        <circle
          cx="1417" cy="348"
          r="16"
          fill="#d2e0ee"
          stroke="#536780"
          stroke-width="4"/>
      </g>

      <!-- Rooster -->
      ${[-65,-40,-15,15,40,65].map(dx=>`
        <line
          x1="${1417+dx}" y1="276"
          x2="${1417+dx}" y2="419"
          stroke="#90a1b4"
          stroke-width="3"
          opacity=".65"/>
      `).join('')}

      <text
        x="1550" y="269"
        text-anchor="middle"
        font-size="14"
        font-weight="bold"
        fill="#203b58">
        DAIKIN
      </text>

      <!-- Compressorindicator -->
      <circle
        cx="1557" cy="457"
        r="7"
        fill="${compressor
          ? '#35d6a4'
          : '#64748b'}"/>

      <!-- Buitentemperatuur -->
      <rect
        x="1348" y="435"
        width="140" height="38"
        rx="11"
        fill="#203047"
        stroke="#9bd2fb"
        stroke-width="2"/>

      <text
        x="1418" y="451"
        text-anchor="middle"
        font-size="10"
        fill="#b6c9dd">
        BUITENTEMPERATUUR
      </text>

      <text
        x="1418" y="467"
        text-anchor="middle"
        font-size="17"
        font-weight="bold"
        fill="#fff">
        ${fmt(outside)} °C
      </text>
      ${trendBeforeText(1418,467,outsideTrend,`${fmt(outside)} °C`,17,'#b6c9dd')}

      <!-- ==================================
           SNEEUWVLOK
      =================================== -->

      <g transform="translate(1549 362)">

        <circle
          r="25"
          fill="${defrost
            ? '#0a477b'
            : '#344459'}"
          stroke="${defrost
            ? '#73d8ff'
            : '#728397'}"
          stroke-width="2"/>

        <g
          class="${defrost
            ? 'snow-pulse'
            : ''}"
          stroke="${defrost
            ? '#9cecff'
            : '#9aabbf'}"
          stroke-width="2.6"
          fill="none"
          stroke-linecap="round"
          stroke-linejoin="round"
          filter="${defrost
            ? 'url(#snowGlow)'
            : 'none'}">

          ${snowArms}
        </g>

        <circle
          r="2.7"
          fill="${defrost
            ? '#d8f7ff'
            : '#9aabbf'}"/>
      </g>

    </g>

    <!-- ==================================
         DAIKIN CIRCULATIEPOMP
    =================================== -->

    ${pumpSVG(
      pumpX,
      pumpY,
      29,
      pump,
      pumpAngle,
      1.3
    )}

    <!-- Duidelijke AAN/UIT-indicator van de WP-circulatiepomp -->
    <rect x="1328" y="171" width="85" height="33" rx="10"
      fill="${pump ? '#1d6e73' : '#37475e'}"
      stroke="#b7cee5" stroke-width="1.5"/>
    <text x="1370" y="192" text-anchor="middle"
      font-size="15" font-weight="bold" fill="#fff">
      ${pump ? 'AAN' : 'UIT'}
    </text>

    <!-- Debiet en pompsnelheid gecentreerd direct boven de WP-pomp -->
    <text
      x="1370" y="65"
      text-anchor="middle"
      font-size="13"
      fill="#bdcee2">
      Debiet: ${fmt(flow)} l/min
    </text>

    <text
      x="1370" y="86"
      text-anchor="middle"
      font-size="13"
      fill="#bdcee2">
      Pompsnelheid: ${fmt(pumpPct,0)}%
    </text>

    <!-- ==================================
         TEMPERATUURVAKJES
    =================================== -->

    <!-- Warmtapwater -->
    ${pipeBox(
      105,194,
      `${fmt(hotWater)} °C`,
      'hot', hotWaterTrend
    )}

    <!-- Koudtapwater -->
    ${pipeBox(
      105,680,
      `${fmt(coldWater)} °C`,
      'cold', coldWaterTrend
    )}

    <!-- Daikin aanvoer, met subtiele temperatuurtrend -->
    ${pipeBox(
      1510,265,
      `${fmt(wpSupply)} °C`,
      'hot', wpSupplyTrend
    )}

    <!-- Daikin retour, met subtiele temperatuurtrend -->
    ${pipeBox(
      1510,450,
      `${fmt(wpReturn)} °C`,
      'cold', wpReturnTrend
    )}

    <!-- Vloerverwarming aanvoer -->
    ${pipeBox(
      floorTempX,270,
      `${fmt(homeSupply)} °C`,
      'mix', homeSupplyTrend
    )}

    <!-- Vloerverwarming retour:
         op de RECHTE leiding y=580 -->
    ${pipeBox(
      floorTempX,580,
      `${fmt(homeReturn)} °C`,
      'cold', homeReturnTrend
    )}

    <!-- Dagprestaties: CV/WW apart; COP uitsluitend CV -->
    <g transform="translate(1480 535)">
      <rect width="390" height="226" rx="16"
        fill="#203047" stroke="#45617c" stroke-width="2"/>
      <text x="19" y="30" font-size="20" font-weight="bold" fill="#eaf3ff">Vandaag</text>
      <!-- On the right side of the header: daily real defrost count from Recorder history. -->
      <text x="185" y="29" font-size="14" fill="#b4c6da">Ontdooicycli vandaag</text>
      ${diagIcon(322,8,'frost','#9cecff')}
      <text x="370" y="30" font-size="20" font-weight="bold" text-anchor="end" fill="#9cecff">${fmt(defrostCountToday,0)}</text>
      <line x1="18" y1="41" x2="372" y2="41" stroke="#45617c"/>
      <text x="258" y="61" font-size="15" font-weight="bold" text-anchor="end" fill="#a1d7ff">CV</text>
      <text x="370" y="61" font-size="15" font-weight="bold" text-anchor="end" fill="#ffb88a">WW</text>
      <text x="19" y="94" font-size="15" fill="#b4c6da">Elektrisch</text>
      <text x="258" y="94" font-size="17" font-weight="bold" text-anchor="end" fill="#a1d7ff">${fmt(electricCvToday,2)} kWh</text>
      <text x="370" y="94" font-size="17" font-weight="bold" text-anchor="end" fill="#ffb88a">${fmt(electricWwToday,2)} kWh</text>
      <text x="19" y="130" font-size="15" fill="#b4c6da">Warmte</text>
      <text x="258" y="130" font-size="17" font-weight="bold" text-anchor="end" fill="#a1d7ff">${fmt(thermalCvToday,2)} kWh</text>
      <text x="370" y="130" font-size="17" font-weight="bold" text-anchor="end" fill="#ffb88a">${fmt(thermalWwToday,2)} kWh</text>
      <text x="19" y="166" font-size="15" fill="#b4c6da">Draaiuren</text>
      <text x="258" y="166" font-size="17" font-weight="bold" text-anchor="end" fill="#a1d7ff">${fmtHours(compressorHoursCvToday)}</text>
      <text x="370" y="166" font-size="17" font-weight="bold" text-anchor="end" fill="#ffb88a">${fmtHours(compressorHoursWwToday)}</text>
      <text x="19" y="202" font-size="15" fill="#b4c6da">Compressorstarts</text>
      <text x="258" y="202" font-size="17" font-weight="bold" text-anchor="end" fill="#a1d7ff">${fmt(compressorStartsCvToday,0)}</text>
      <text x="370" y="202" font-size="17" font-weight="bold" text-anchor="end" fill="#ffb88a">${fmt(compressorStartsWwToday,0)}</text>

    </g>

    <!-- Klok exact even breed als het 390px Vandaag-blok eronder.
         Alles is uniform 390/309 geschaald; geen tekstvervorming. -->
    <g>
      <rect x="1480" y="52" width="390" height="172" rx="28"
            fill="#203047" stroke="#344d69" stroke-width="2.5"/>
      <text x="1675" y="140"
            text-anchor="middle"
            dominant-baseline="central"
            font-family="'Arial', 'Roboto', sans-serif"
            font-size="94" font-weight="700"
            font-variant-numeric="tabular-nums"
            fill="#ffd166"
            stroke="#5a3d08" stroke-width="1.5"
            paint-order="stroke fill">
        ${digitalClock}
      </text>
    </g>

    <!-- ==================================
         PRESTATIES
    =================================== -->

    ${metric(
      1296,775,140,
      'COP',
      fmt(cop,2),
      '#79e0bb',
      'cop'
    )}

    ${metric(
      1448,775,140,
      'Elektrisch',
      `${fmt(electric,2)} ${unit(
        'sensor.daikin_altherma_4_opgenomen_vermogen'
      )}`,
      '#a1d7ff',
      'bolt'
    )}

    ${metric(
      1600,775,155,
      'Thermisch',
      `${fmt(thermal,2)} ${unit(
        'sensor.daikin_altherma_4_thermisch_vermogen_warmtepomp'
      )}`,
      '#ffb88a',
      'heat'
    )}

    <!-- Transparante aanraakvlakken; bij voorladen opent geel het doel en wit de gemeten waarde. -->
    ${historyHit(112,277,112,48,'sensor.warmtepomp_regeling_pt1000_1','Boiler boven')}
    ${historyHit(112,451,112,48,'sensor.daikin_altherma_4_boilertemperatuur','Boiler midden')}
    ${historyHit(1090,277,116,48,'sensor.warmtepomp_regeling_pt1000_3','Buffer boven')}
    ${preloadOn && preloadTopGoal !== null ? historyHit(1148,277,64,58,existingEntity('sensor.warmtepomp_regeling_buffer_actueel_doel_boven','sensor.buffer_actueel_doel_boven','sensor.warmtepomp_regeling_buffer_top_goal_211'),'Voorlaaddoel buffer boven') : ''}
    ${historyHit(1090,421,116,48,'sensor.warmtepomp_regeling_pt1000_4','Buffer midden')}
    ${preloadOn && preloadMidGoal !== null ? historyHit(1148,421,64,58,existingEntity('sensor.warmtepomp_regeling_buffer_actueel_doel_midden','sensor.buffer_actueel_doel_midden','sensor.warmtepomp_regeling_buffer_mid_goal_211'),'Voorlaaddoel buffer midden') : ''}
    ${historyHit(1090,556,116,48,'sensor.warmtepomp_regeling_pt1000_2','Buffer onder')}
    ${historyHit(395,396,111,25,'sensor.xiaomi_klimaat_gateway_temperatuur','Woonkamer huidig')}
    ${historyHit(395,424,111,25,'climate.arduino_ethernet_woonkamer','Woonkamer gevraagd')}
    ${historyHit(782,307,96,34,existingEntity('sensor.warmtepomp_regeling_werkelijke_klepaansturing','sensor.warmtepomp_regeling_klepvraag'),'Mengklep percentage')}
    ${historyHit(1150,20,160,105,wpWantedEntity,'Gewenste Daikin aanvoer')}
    ${historyHit(1207,165,86,35,'sensor.daikin_altherma_4_actuele_bedrijfsstatus','Daikin CV of WW')}
    ${historyHit(1314,47,124,25,'sensor.daikin_altherma_4_debiet','Daikin debiet')}
    ${historyHit(1314,72,124,27,'sensor.daikin_altherma_4_circulatiepompsnelheid','Daikin pompsnelheid')}
    ${historyHit(55,174,100,40,'sensor.warmtepomp_regeling_pt100_2','Warmtapwater')}
    ${historyHit(55,660,100,40,'sensor.warmtepomp_regeling_pt100_1','Koudtapwater')}
    ${historyHit(1460,245,100,40,existingEntity('sensor.daikin_altherma_4_aanvoertemperatuur_warmtewisselaar','sensor.daikin_altherma_4_wp_aanvoer_platenwarmtewisselaar_phe'),'Daikin aanvoer')}
    ${historyHit(1460,430,100,40,existingEntity('sensor.daikin_altherma_4_wp_retour_naar_platenwarmtewisselaar','sensor.daikin_altherma_4_retourwatertemperatuur'),'Daikin retour')}
    ${historyHit(550,250,100,40,'sensor.warmtepomp_regeling_pt100_4','Vloerverwarming aanvoer')}
    ${historyHit(550,560,100,40,'sensor.warmtepomp_regeling_pt100_3','Vloerverwarming retour')}
    ${historyHit(1640,611,104,30,'sensor.wp_elektrisch_cv_vandaag','Elektrisch CV')}
    ${historyHit(1752,611,115,30,'sensor.wp_elektrisch_ww_vandaag','Elektrisch WW')}
    ${historyHit(1640,647,104,30,'sensor.wp_thermisch_cv_vandaag','Geleverde warmte CV')}
    ${historyHit(1752,647,115,30,'sensor.wp_thermisch_ww_vandaag','Geleverde warmte WW')}
    ${historyHit(1640,683,104,30,'sensor.wp_compressor_draaiuren_cv_vandaag','Draaiuren CV')}
    ${historyHit(1752,683,115,30,'sensor.wp_compressor_draaiuren_ww_vandaag','Draaiuren WW')}
    ${historyHit(1640,719,104,30,'sensor.wp_compressor_starts_cv_vandaag','Compressorstarts CV')}
    ${historyHit(1752,719,115,30,'sensor.wp_compressor_starts_ww_vandaag','Compressorstarts WW')}
    ${historyHit(1667,538,194,37,'sensor.wp_ontdooicycli_vandaag_v7','Ontdooicycli vandaag')}
    ${historyHit(1296,775,140,100,'sensor.daikin_altherma_4_cop','COP')}
    ${historyHit(1448,775,140,100,'sensor.daikin_altherma_4_opgenomen_vermogen','Elektrisch vermogen')}
    ${historyHit(1600,775,155,100,'sensor.daikin_altherma_4_thermisch_vermogen_warmtepomp','Thermisch vermogen')}
    <!-- Nieuwe historiegebieden 1.1.4: pomp, ontdooien en compressorindicator -->
    ${historyHit(648,239,114,108,'binary_sensor.warmtepomp_regeling_circulatiepomp','Pomp vloerverwarming')}
    ${historyHit(1321,101,103,110,'binary_sensor.daikin_altherma_4_circulatiepomp','Pomp warmtepomp')}
    ${historyHit(1817,322,85,85,'binary_sensor.daikin_altherma_4_ontdooien_actief_discrete_input','Ontdooien')}
    ${historyHit(1833,423,73,73,'binary_sensor.daikin_altherma_4_compressor','Compressorindicator')}
    ${historyHit(1656,428,144,54,'sensor.daikin_altherma_4_buitentemperatuur','Buitentemperatuur')}

    <!-- Kamertemperaturen boven verkeer, muziek en verlichting -->
    <g transform="translate(120 775)">
      <rect width="872" height="100" rx="12" fill="#203047" stroke="#344d69" stroke-width="1.5"/>
      ${roomRows.map(([name, climate], i) => {
        const width = 872 / roomRows.length;
        const x = i * width;
        const current = name === 'Woonkamer' ? roomCurrent : roomValue(climate,'current_temperature');
        const desired = name === 'Woonkamer' ? roomTarget : roomValue(climate,'temperature');
        return `
          <g transform="translate(${x} 0)">
            ${i ? '<line x1="0" x2="0" y1="13" y2="87" stroke="#344d69"/>' : ''}
            <text x="${width / 2}" y="24" text-anchor="middle" font-size="15" font-weight="bold" fill="#eaf3ff">${name}</text>
            <text x="6" y="53" font-size="11" fill="#b4c6da">Huidig</text>
            <text x="${width - 6}" y="53" text-anchor="end" font-size="14" font-weight="bold" fill="#a1d7ff">${fmt(current)} °C</text>
            <text x="6" y="80" font-size="11" fill="#b4c6da">Gevraagd</text>
            <text x="${width - 6}" y="80" text-anchor="end" font-size="14" font-weight="bold" fill="#ffdc91">${fmt(desired)} °C</text>
          </g>`;
      }).join('')}
    </g>
    <!-- Dashboard 1.1.41: decimaalprecisie en juiste CV-dag-COP-historie. -->
    <g transform="translate(1004 775)">
      <rect width="280" height="100" rx="12" fill="#203047" stroke="#344d69" stroke-width="1.5"/>
      <text x="15" y="24" font-size="15" fill="#b4c6da">Laatste ontdooiing</text>
      ${diagIcon(244,12,'frost','#a1d7ff')}
      <text x="15" y="44" font-size="13" fill="#b4c6da">Geleden</text>
      <text x="15" y="75" font-size="18" font-weight="bold" fill="#a1d7ff">${safe(defrostAge)}</text>
      <line x1="140" x2="140" y1="37" y2="82" stroke="#344d69" stroke-width="1"/>
      <text x="154" y="44" font-size="13" fill="#b4c6da">Duur</text>
      <text x="154" y="75" font-size="18" font-weight="bold" fill="#a1d7ff">${safe(defrostDurationText)}</text>
    </g>
    <!-- Actueel netvermogen van de ESP32-P1 meter (twee vakken onderaan) -->
    <g transform="translate(710 894)">
      <rect width="282" height="100" rx="12" fill="#203047" stroke="#344d69" stroke-width="1.5"/>
      <text x="15" y="26" font-size="15" fill="#b4c6da">Elektra verbruik (net)</text>
      ${diagIcon(243,12,'bolt','#ffd27a')}
      <text x="15" y="69" font-size="26" font-weight="bold" fill="#ffd27a">${fmt(p1ImportKw,3)} kW</text>
    </g>
    <g transform="translate(1004 894)">
      <rect width="280" height="100" rx="12" fill="#203047" stroke="#344d69" stroke-width="1.5"/>
      <text x="15" y="26" font-size="15" fill="#b4c6da">Zon (teruglevering)</text>
      ${diagIcon(244,12,'solar','#79e0bb')}
      <text x="15" y="69" font-size="26" font-weight="bold" fill="#79e0bb">${fmt(p1ExportKw,3)} kW</text>
    </g>
    <g transform="translate(1296 894)">
      <rect width="220" height="100" rx="12" fill="#203047" stroke="#344d69" stroke-width="1.5"/>
      <text x="15" y="24" font-size="15" fill="#b4c6da">Gem. dag-COP CV</text>
      ${diagIcon(184,12,'cop','#79e0bb')}
      <text x="15" y="65" font-size="25" font-weight="bold" fill="#79e0bb">${fmt(dayCOPcv,2)}</text>
    </g>
    <g transform="translate(1528 894)">
      <rect width="227" height="100" rx="12" fill="#203047" stroke="#344d69" stroke-width="1.5"/>
      <text x="15" y="24" font-size="15" fill="#b4c6da">Gem. dag-COP WW</text>
      ${diagIcon(191,12,'cop','#79e0bb')}
      <text x="15" y="65" font-size="25" font-weight="bold" fill="#79e0bb">${fmt(dayCOPww,2)}</text>
    </g>
    ${historyHit(1004,775,140,100,preferSql ? 'sensor.wp_ontdooiing_recorder' : hasDefrostHistory ? 'sensor.wp_ontdooitijd_laatst_bevestigd' : 'binary_sensor.daikin_altherma_4_ontdooien_actief_discrete_input','Laatste ontdooiing')}
    ${historyHit(1144,775,140,100,preferSql ? 'sensor.wp_ontdooiing_recorder' : 'sensor.wp_ontdooiduur_laatst_bevestigd','Duur laatste ontdooiing')}
    ${historyHit(710,894,282,100,'sensor.esp32_p1_meter_actueel_afgenomen_vermogen','Actuele netafname')}
    ${historyHit(1004,894,280,100,'sensor.esp32_p1_meter_actueel_teruggeleverd_vermogen','Actuele teruglevering')}
    ${historyHit(1296,894,220,100,'sensor.wp_dag_cop_cv','Gemiddelde dag-COP CV')}
    ${historyHit(1528,894,227,100,'sensor.wp_dag_cop_ww','Gemiddelde dag-COP WW')}
    <!-- Alle (mobiel grotere) geschiedeniszones bovenop het schema -->
    ${historyOverlay()}
  </svg>

  </div>`;

}

export function verkeerLabel(states,entity){

  const current = states['sensor.route_sitske_verkeersvertraging'];
  const raw = current?.state;
  if (raw === undefined || raw === null || ['unknown', 'unavailable', ''].includes(String(raw))) return 'Geen gegevens';
  const delay = Number(raw);
  if (!Number.isFinite(delay)) return 'Geen gegevens';
  return delay < 1 ? 'Geen file' : `+${Math.round(delay)} min`;

}

export function trafficColor(states,entity){

  const d=Number(entity?.state);
  return !entity || !Number.isFinite(d) ? '#9eafc0' : d>=5 ? '#ff7777' : d>=2 ? '#ffc166' : '#7de0b5';

}

export function muziekLabel(states,entity){
 return entity?.state === 'playing' ? 'Muziek · Speelt' : (entity?.state === 'paused' ? 'Muziek · Pauze' : 'Muziek'); 
}

export function musicLogo(states,entity){

  const player = states['media_player.unnamed_room_unnamed_room'];
  const uri = String(player?.attributes?.media_content_id || '').toLowerCase();
  if (uri.includes('srgstr08') || uri.includes('skyradio')) {
    return `<img src="./asset_e5b412829aadf492.png" style="width:47px;height:47px;object-fit:contain;vertical-align:middle;border-radius:4px;" />`;
  } else if (uri.includes('joe_nl') || uri.includes('audio-streaming.joe.nl')) {
    return `<span style="font-weight:900;color:#ffdf80">JOE</span>`;
  } else if (uri.includes('x-sonos-spotify') || uri.includes('spotify%3a') || uri.includes('spotify:')) {
    return `<span style="font-weight:bold;font-size:26px;color:#1ed760">♫</span>`;
  }
  return '<span style="font-size:30px;color:#7de0b5">♫</span>';

}

export function woonkamerlichtLabel(states,entity){

  const status = states['light.woonkamer_woonkamer']?.state;
  if (status === 'on') return 'Aan';
  if (status === 'off') return 'Uit';
  return 'Onbekend';

}

export function brightness(states){
  const lightState = states['light.woonkamer_woonkamer']?.state;
  const outsideDark = states['sun.sun']?.state === 'below_horizon';
  const awake = Date.now() < (this.__wpAwakeUntil341 || 0);
  if (awake) return '1';
  if (lightState === 'on') return '0.50';
  if (lightState === 'off' && outsideDark) return '0.20';
  return '1';

}