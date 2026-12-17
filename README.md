# Warmtepompcentrale

3D-dashboard voor Home Assistant met live inzicht in je warmtepomp, boiler, buffervat, vloerverwarming en kamerthermostaten.

[English ↓](#english)

## Dashboard

![Warmtepompcentrale met voorbeeldgegevens](docs/dashboard.jpg)

- Temperaturen, pompen, kleppen en waterstroming.
- Elektrisch en thermisch vermogen, COP en dagstatistieken.
- Thermostaten, muziek, verlichting en verkeersinformatie.
- Lichte weergave voor touchscreens.

## Thermostaten

![Thermostaatvenster met temperatuurhistorie](docs/thermostaat.jpg)

Tik op een kamer om de gewenste temperatuur aan te passen. De grafiek toont de gemeten en ingestelde temperatuur over 6 uur, 24 uur, 3 dagen of 7 dagen.

## Installatie

1. Voeg `https://github.com/ArduinoOpel/Warmtepomp-centrale.git` toe aan de app-store van Home Assistant.
2. Installeer Warmtepompcentrale.
3. Koppel je entiteiten onder **Configuratie** en start de app.

De afbeeldingen bevatten voorbeeldgegevens.

### Dagstatistieken

Vanaf 1.1.0 berekent de add-on CV-/WW-energie, draaiuren, starts, dag-COP en ontdooicycli intern. Bronentiteiten staan onder `daikin`; interval, tijdzone, ontdooitussenruimte en historieperiode onder `dagstatistieken`. Recorder moet de bronnen vastleggen. Kies `modus: extern` om oude helpers te blijven gebruiken. Controleer de nieuwe waarden en eventuele andere afhankelijkheden voordat je de losse YAML-pakketten verwijdert.


---

## English

A 3D Home Assistant dashboard for monitoring a heat pump, hot water cylinder, buffer tank, underfloor heating and room thermostats.

- Live temperatures, pumps, valves, flow, power and COP.
- Room controls with measured and target temperature history.
- Lightweight display mode for touchscreens.

![Dashboard preview](docs/dashboard.jpg)

![Thermostat preview](docs/thermostaat.jpg)

### Installation

Add `https://github.com/ArduinoOpel/Warmtepomp-centrale.git` to the Home Assistant app store, install Warmtepompcentrale, configure your entities, and start the app.

The images show illustrative sample data.

### Daily statistics

From 1.1.0, heating/DHW energy, run time, starts, COP and defrost cycles are calculated internally using Recorder and the configured `daikin` entities. Settings are under `dagstatistieken`; select `modus: extern` to retain existing external helpers. Verify the new values and dependencies before removing the old YAML packages.

