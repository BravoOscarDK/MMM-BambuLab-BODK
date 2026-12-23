# MMM-BambuLab-BODK

## Description

A configurable MagicMirror² module for local Bambu Lab printer status over MQTT/TLS. English is the default language; Danish is available with `language: "da"`.

Display status, job name, progress, remaining time, estimated finish time, layers, temperatures, fans, speed profile and AMS filament slots. Each section can be enabled or disabled separately. Includes a compact layout, CSS customization, optional notifications and multiple printer instances.

Inspired by [MMM-Bambulink](https://github.com/TAGinside/MMM-Bambulink) and [MMM-BambuLabNotify](https://github.com/LuckyDuckTx/MMM-BambuLabNotify). Follows [MagicMirror² module conventions](https://docs.magicmirror.builders/development/). Requests a full status report on connection; sends no print or machine control commands.

### Preview

Fictional print job with the optional 3MF thumbnail enabled and AMS filament slots.

![BambuLab example with fictional data](docs/images/example.png)

The [browser preview](docs/preview.html) uses fictional data only; it does not validate external services or hardware.

## Requirements

Node.js 22 or newer, also supported by your MagicMirror² installation. A compatible Bambu Lab printer with local MQTT/TLS access and network access to TCP port 8883 are required.

Enable local printer access as required by your model and firmware. Find the local IP address, serial number and LAN access code in the printer network settings or Bambu Studio. MagicMirror² must reach TCP port 8883. Availability depends on printer model, firmware and LAN settings; Bambu Cloud login is not supported.

## Installation

Run these commands on the device running MagicMirror²:

```sh
cd ~/MagicMirror/modules
git clone https://github.com/BravoOscarDK/MMM-BambuLab-BODK.git
cd MMM-BambuLab-BODK
npm install
```

Keep the folder name `MMM-BambuLab-BODK` unchanged. Complete the configuration below, then restart MagicMirror² using your usual startup method.

## Configuration

Add this entry to the `modules` array in `~/MagicMirror/config/config.js`, then restart MagicMirror²:

```js
{
  module: "MMM-BambuLab-BODK",
  position: "top_right",
  header: "3D printer",
  config: {
    host: "192.168.1.100",
    serial: "YOUR_PRINTER_SERIAL",
    accessCode: "YOUR_LAN_ACCESS_CODE",
    printerName: "My Bambu Lab",
    showPrintThumbnail: true,
    thumbnailSize: 80,
    language: "en",
    showAMSHumidity: true,
    showAMSTemperature: true,
    showAMS: true,
    showFans: false,
    showChamber: false
  }
},
```

See [config.example.js](config.example.js) for all display switches. Add a separate module entry for each printer; each instance has its own connection.

| Option | Default | Description |
| --- | --- | --- |
| `host` | `""` | Printer local IP address or DNS name |
| `serial` | `""` | Printer serial number |
| `accessCode` | `""` | Printer LAN access code |
| `port` | `8883` | MQTT/TLS port |
| `printerName` | `"Bambu Lab"` | Display name |
| `language` | `"en"` | English (`en`) or Danish (`da`); an empty value follows the MagicMirror² global language |
| `layout` | `"default"` | `default` or `compact` |
| `width` | `"320px"` | CSS width |
| `animationSpeed` | `0` | Transition duration in milliseconds. Set to 0 to prevent fading on frequent printer updates. Identical views skip the refresh. |
| `staleAfter` | `180000` | Milliseconds without a report before showing a warning |
| `hideWhenIdle` | `false` | Hide module content while IDLE or FINISH |
| `rejectUnauthorized` | `false` | Allow the printer's self-signed TLS certificate. Use on a trusted LAN. True requires a certificate trusted by Node.js. |
| `notifications` | `false` | SHOW_ALERT on state changes; requires the standard alert module |
| `notificationStates` | `["RUNNING", "PAUSE", "FINISH", "FAILED"]` | States that trigger notifications |

All display options accept `true` or `false` independently:

| Option | Default | Content |
| --- | --- | --- |
| `showPrinterName` | `true` | Printer name |
| `showConnection` | `true` | Connection status |
| `showStatus` | `true` | Printer state |
| `showFile` | `true` | Job/file name |
| `showPrintThumbnail` | `false` | Center the embedded 3MF preview below the file row, independently of `showFile` |
| `thumbnailSize` | `80` | Square image size in pixels (32–256) |
| `showProgress` | `true` | Percentage and progress bar |
| `showRemaining` | `true` | Remaining hours and minutes |
| `showFinishTime` | `true` | Estimated completion time while RUNNING (24-hour clock) |
| `showLayers` | `true` | Current / total layers |
| `showTemperatures` | `true` | Nozzle (left) and bed (right), actual / target |
| `showChamber` | `false` | Chamber temperature |
| `showFans` | `false` | Part, auxiliary and chamber fans |
| `showSpeed` | `false` | Speed profile |
| `showAMSHumidity` | `true` | AMS relative humidity (%) or the reported level (1–5) below Nozzle and Bed |
| `showAMSTemperature` | `true` | AMS temperature in °C on the same row, independent of slot visibility |
| `showAMS` | `true` | AMS slots, materials, colors and active slot |
| `showErrors` | `true` | Printer error code |
| `showLastUpdate` | `false` | Last report time |

Unreported values display as `—`. Progress appears on the left and remaining time on the right, above the progress bar. Each AMS uses two columns with slots 1 and 2 above slots 3 and 4. Missing slots leave their position empty. External spools and camera images are not implemented. Fan percentages use the protocol's 0–15 scale. New firmware formats may need adjustments. Estimated finish time uses the report timestamp and remaining time; it is hidden for stale data or paused prints. The first state after startup or reconnection triggers no notification.

### Styling

Copy the desired rules from [custom.example.css](custom.example.css) into `~/MagicMirror/css/custom.css`. The file includes separate sizes and colors for each field, the progress bar and AMS indicators. Fresh status reports use bold text and a matching dot. Ready is white, Preparing orange, Slicing purple, Printing green, Paused yellow, Finished blue, Failed red and Unknown gray. The highlight disappears when data becomes stale. The active AMS slot shows an arrow before the filament color and material.

For a quick theme change, use the following overrides.

```css
.MMM-BambuLab-BODK .bambu-bodk {
  --bambu-accent: #ffffff;
  --bambu-warning: #ffb454;
  --bambu-track: #333333;
  --bambu-font-size: 18px;
  --bambu-gap: 6px;
}
```

You can also style `.bambu-title`, `.bambu-row`, `.bambu-label`, `.bambu-value`, `.bambu-progress` and `.bambu-tray`. Standard MagicMirror² `header`, `position` and `classes` options are supported.

### 3MF thumbnails

The example enables thumbnails. Omit `showPrintThumbnail` to disable file transfers. The helper uses the same LAN credentials and TLS verification setting over implicit FTPS (TCP 990 plus passive data connections). Use a trusted LAN. Support depends on local file access and firmware, regardless of printer model.

During preparation, printing or pause, the helper reads the reported 3MF path or a matching file in the printer root or /cache. It downloads up to 64 MiB in memory per attempt and keeps only the PNG for the active job. Missing files are retried on status reports up to twice, at least 30 seconds apart. No image appears for unavailable FTPS, missing or oversized previews (512 KiB or 2048 pixels per side), ambiguous plates or stale status. The remaining display works independently.

The helper also checks local paths in the printer's `url` field. It never connects to a host supplied by that field. If all three download attempts fail, check the MagicMirror² server log for `Thumbnail unavailable`. No download starts until the printer reports a usable file path or job name.

For a print named `Model_plate_3`, the helper tries the full job name first, then looks for `Model.gcode.3mf` or `Model.3mf`. If multiple previews exist and the printer supplies no explicit plate number, the suffix selects plate 3.

Explicit local 3MF paths take priority. Otherwise the helper first tries the cached job name, for example `/cache/Model_plate_3.3mf`. From the installed module directory, run `node lib/thumbnail.js "Model_plate_3.3mf"` with the actual cached filename to test one download and list embedded image names and sizes. The test reads the standard MagicMirror configuration and saves no files.

The diagnostic reports login, byte counts, elapsed time and error details. Transfers allow 30 seconds of socket inactivity and up to five minutes overall per attempt. A slow transfer can continue in the background while print status updates.

## Language

English is the default, independently of the MagicMirror² global language. Set the language in this module's `config`:

```js
language: "en" // English (default); use "da" for Danish.
```

Unsupported languages fall back to English. Custom labels, device names and upstream data retain their configured or reported values. Technical logs and diagnostic errors are in English.

For this module, an explicitly empty `language` value follows the MagicMirror² global language. Use `"en"` to keep English selected explicitly. Use the exact codes `en` or `da`.

## Updating

For an installation created with `git clone`:

```sh
cd ~/MagicMirror/modules/MMM-BambuLab-BODK
git pull --ff-only
npm install
```

Restart MagicMirror² using your usual startup method. Keep your module settings in `~/MagicMirror/config/config.js`. If Git reports local changes or diverging branches, preserve those changes and resolve the issue before updating. A ZIP download or copied folder must be replaced manually or migrated to a Git clone before using `git pull`.

## Troubleshooting

If the display shows `undefined` at startup, check the browser console for
`BambuBodkTexts is not defined`. Update the module and reload the display.
The module now requests its own translations by path so other modules can
load files with the same name.

Each AMS gets a row only when it reports a visible reading. Sensor availability depends on the hardware and firmware. The module uses MQTT `humidity_raw` (1–100%) or falls back to `humidity` (1–5). It treats zero readings as unavailable and displays `temp` only between 0 and 100 °C (exclusive).

For connection errors, check IP address, port, serial number, LAN access code, local access settings and firewall. The module reconnects every five seconds. "Waiting for printer data" means MQTT is connected but no report has arrived. Error codes are displayed as reported; consult Bambu Lab for their meaning.

The LAN access code is stored in your MagicMirror² configuration. Do not publish that configuration. The module does not return the access code in status messages or log raw printer data.

## Validation

```sh
npm run check
npm test
```

Automated tests use simulated reports and MQTT connections. Physical printer connectivity and operation in a running MagicMirror² installation still need hardware testing.

## License

MIT. See [LICENSE](LICENSE) for license terms and attribution.
