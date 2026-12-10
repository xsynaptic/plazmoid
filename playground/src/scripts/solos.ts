interface Solo {
	markup: string;
	sheets: Array<string>;
	warns?: string;
}

export const sheetMaterial: Record<string, Array<string>> = {
	button: ['core', 'cap', 'well', 'keycap'],
	dial: ['core', 'cap', 'glass', 'readout', 'value', 'arc', 'scale'],
	envelope: ['core', 'glass', 'readout', 'reticle'],
	keyboard: ['core', 'cap'],
	led: ['core', 'lens'],
	meter: ['core', 'lens', 'groove'],
	number: ['core', 'cap', 'value'],
	plate: ['core'],
	region: ['core', 'cap'],
	ring: ['core', 'arc'],
	screen: ['core', 'glass', 'pane', 'well'],
	segmented: ['core', 'cap', 'well', 'keycap'],
	slider: ['core', 'cap', 'glass', 'readout', 'value', 'groove', 'scale'],
	spectrum: ['core'],
	switch: ['core', 'cap'],
	ticker: [],
	toggle: ['core', 'cap', 'well', 'keycap'],
	waveform: ['core', 'cap', 'glass', 'readout', 'value'],
	wavestrip: ['core', 'cap', 'glass', 'readout', 'value'],
	xy: ['core', 'cap', 'glass', 'readout', 'reticle'],
};

const icon = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 4l14 8-14 8z" /></svg>';

// `warns` names the sheet a case leaves out, which its markup needs
export const solos: Record<string, Solo> = {
	button: {
		markup: `<pzm-button aria-label="Mute" pressed latching>${icon}</pzm-button>`,
		sheets: ['button'],
	},
	'button-led': {
		markup:
			'<pzm-button aria-label="Power" pressed latching><span class="pzm-led"></span></pzm-button>',
		sheets: ['button', 'led'],
	},
	dial: { markup: '<pzm-dial aria-label="Level" value="50"></pzm-dial>', sheets: ['dial'] },
	envelope: {
		markup: '<pzm-envelope aria-label="Shape"></pzm-envelope>',
		sheets: ['envelope'],
	},
	keyboard: {
		markup: '<pzm-keyboard aria-label="Keyboard" highlighted="64 67" accented="60"></pzm-keyboard>',
		sheets: ['keyboard'],
	},
	led: { markup: '<span class="pzm-led" data-pzm-lit></span>', sheets: ['led'] },
	meter: { markup: '<pzm-meter max="0" min="-60"></pzm-meter>', sheets: ['meter'] },
	'no-button': {
		markup: `<span class="pzm-ring"><pzm-button aria-label="Loop" latching>${icon}</pzm-button></span>`,
		sheets: ['ring'],
		warns: 'button.css',
	},
	'no-led': {
		markup: '<pzm-button aria-label="Power" latching><span class="pzm-led"></span></pzm-button>',
		sheets: ['button'],
		warns: 'led.css',
	},
	'no-led-slider': {
		markup:
			'<pzm-slider aria-label="Pitch" default="0" max="8" min="-8" origin="0" value="0"><span class="pzm-led"></span></pzm-slider>',
		sheets: ['slider'],
		warns: 'led.css',
	},
	number: {
		markup:
			'<pzm-number aria-label="Tempo" max="300" min="20" step="0.5" value="120"></pzm-number>',
		sheets: ['number'],
	},
	plate: {
		markup:
			'<section aria-label="Plate" class="pzm-plate"><h2 class="pzm-plate-title">Plate</h2></section>',
		sheets: ['plate'],
	},
	region: {
		markup:
			'<pzm-wavestrip aria-label="Position" max="300" value="150"><pzm-region aria-label="Shown above" end="180" start="120"></pzm-region></pzm-wavestrip>',
		sheets: ['wavestrip', 'region'],
	},
	ring: {
		markup:
			'<span aria-label="Import" aria-valuenow="40" class="pzm-ring" role="progressbar" style="--pzm-ring-to: 0.4"></span>',
		sheets: ['ring'],
	},
	'ring-button': {
		markup: `<span class="pzm-ring" style="--pzm-ring-to: 0.5"><pzm-button aria-label="Loop" pressed latching>${icon}</pzm-button></span>`,
		sheets: ['button', 'ring'],
	},
	screen: { markup: '<div class="pzm-screen">440 Hz</div>', sheets: ['screen'] },
	segmented: {
		markup:
			'<pzm-segmented aria-label="Mode" value="lp"><span data-pzm-value="lp">LP</span><span data-pzm-value="hp">HP</span></pzm-segmented>',
		sheets: ['segmented'],
	},
	slider: {
		markup: '<pzm-slider aria-label="Send" step="5" value="35"></pzm-slider>',
		sheets: ['slider'],
	},
	switch: {
		markup:
			'<pzm-switch aria-label="Talk" value="off"><span data-pzm-value="off">Off</span><span data-pzm-value="on">On</span></pzm-switch>',
		sheets: ['switch'],
	},
	ticker: {
		markup: '<pzm-ticker>A title that scrolls when it does not fit</pzm-ticker>',
		sheets: ['ticker'],
	},
	toggle: {
		markup:
			'<pzm-toggle aria-label="Route" value="a"><span data-pzm-value="a">A</span><span data-pzm-value="b">B</span></pzm-toggle>',
		sheets: ['toggle'],
	},
	waveform: {
		markup: '<pzm-waveform aria-label="Detail" max="300" value="150"></pzm-waveform>',
		sheets: ['waveform'],
	},
	wavestrip: {
		markup: '<pzm-wavestrip aria-label="Position" max="300" value="150"></pzm-wavestrip>',
		sheets: ['wavestrip'],
	},
	xy: { markup: '<pzm-xy aria-label="Pad" x="30" y="70"></pzm-xy>', sheets: ['xy'] },
};
