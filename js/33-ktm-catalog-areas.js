/* Read-only classification shared by KTM catalog views. No SKU or brand guesses. */
(() => {
    'use strict';
    const areas = Object.freeze([
        {id:'klima', label:'Klima'}, {id:'kaelte', label:'Kältetechnik'},
        {id:'montage', label:'Montagematerial'}, {id:'other', label:'Sonstiges'}
    ].map(Object.freeze));
    const normalize = value => String(value ?? '').toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
    const refrigerant = /\b(?:expansionsventil|expansionsorgan|einspritzventil|expansion valve|kaelteanlage|kaeltemittel|kaeltekompressor|kaelteverdichter|kaelteaggregat|verbundanlage|gaskuehler|sauggasfilter|filtertrockner|magnetventil|kuehlstellenregler|verfluessigungssatz|silensys|fluessigkeitssammler|verdampfer|verfluessiger|kuehlzelle|tiefkuehl|kaeltetechnik)\w*/;
    const mount = /\b(?:\w*schraube[n]?|\w*duebel[n]?|\w*schelle[n]?|befestigung|montagematerial|schwerlastanker|gewindestange|unterlegscheibe|dichtband|dichtmasse|kabelbinder|kleinmaterial)\w*/;
    const climate = /\b(?:klima\w*|(?:multi|single) split|innengeraet|aussengeraet|luftschleier|waermepumpe|kabelkanal|kabelkanaele|kondensat\w*|kaeltemittelleitung|kupfer\s*(?:rohr|leitung|ring|rolle|bund)|\w*rohrkupfer)\b/;
    const condensate = /\bkondensat\w*/;
    const copperLine = /\b(?:kupfer\s*(?:rohr|leitung|ring|rolle|bund)\w*|kaeltemittelleitung\w*)/;
    const copperPart = /\b(?:kupfer\s*(?:rohr)?\s*(?:bogen|fitting|muffe|winkel|reduzier|adapter|nippel)|t stueck)\w*/;
    const climateMount = /\b(?:wandkonsole|aussenwandkonsole|aussenkonsole|standkonsole|bodenkonsole|standfuss|big\s*foot|montageblock|schwingungsdaempfer)\w*/;
    function classify(material) {
        const name = normalize(material?.name);
        const series = normalize(material?.series);
        const category = normalize(material?.category);
        const type = normalize(material?.bauart);
        // Strong product identity beats old, broadly assigned folders. Do not
        // read notes/descriptions, which often name another bundled component.
        if (/\b(?:expansionsventil|expansionsorgan|einspritzventil|expansion valve)\w*/.test(name)) return 'kaelte';
        if (condensate.test(name) || /\bkabel(?:kanal|kanaele)\w*|\bablaufheizung\w*/.test(name) ||
            /\bablaufheizungen\b/.test(category)) return 'klima';
        if (copperLine.test(name) && !copperPart.test(name)) return 'klima';
        if (/\b(?:verteilerbox|y verteiler)\b/.test(name) &&
            /\b(?:inneneinheit\w*|innengeraet\w*|ie|(?:multi|single) split|vrf|vrv)\b/.test(name + ' ' + type)) return 'klima';
        if (refrigerant.test(name)) return 'kaelte';
        if (mount.test(name) || climateMount.test(name)) return 'montage';
        if (climate.test(name) || climate.test(type)) return 'klima';
        if (condensate.test(category) || /\bkabel(?:kanal|kanaele)\w*/.test(category) ||
            (copperLine.test(series) && !copperPart.test(name) && !copperPart.test(series))) return 'klima';
        if (refrigerant.test(category) || refrigerant.test(series)) return 'kaelte';
        if (mount.test(category) || /\bmontage\b/.test(category)) return 'montage';
        if (climate.test(category) || climate.test(series)) return 'klima';
        return 'other';
    }
    globalThis.ktmCatalogAreas = Object.freeze({areas, classify});
})();
