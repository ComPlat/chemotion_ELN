import expect from 'expect';
import {
  setupComponentRows, shownSegments, linkedElsewhere, withoutLinks, setupLayerLinks,
  tidyLinks, keepLinksUnique, detailsFormKlassIds, componentFromAnswer,
} from 'src/apps/mydb/elements/details/deviceDescriptions/SetupComponents';

const row = (id, shortLabel = `DD-${id}`) => ({ device_description_id: id, short_label: shortLabel });
const segment = (klassId, label, layers) => ({
  segment_klass_id: klassId, klass_label: label, properties: { layers },
});
const klass = (id, tab) => ({
  id,
  element_klass: { name: 'device_description' },
  metadata_release: { element: { tab, type: '' } },
});
// Klasses 34 and 37 are Details forms, 1 is a Properties form.
const klasses = [klass(1, 'properties'), klass(34, 'detail'), klass(37, 'detail')];
const picks = (...ids) => [{ index: 0, segments: ids.map((id) => ({ segment_klass_id: id })) }];
const setupOf = (rows, segments, ontologies = picks(37, 34)) => ({
  type: 'device_description', device_class: 'setup', setup_descriptions: { setup: rows }, segments, ontologies,
});
const linksOf = (segments) => segments.map((s) => Object.values(s.properties.layers).map((l) => l.links));

describe('setupComponentRows', () => {
  it('lists the Setup description rows that link a device, one per device', () => {
    const setup = { setup_descriptions: { setup: [row(39), row(''), row(40), row(39, 'again')] } };

    expect(setupComponentRows(setup).map((r) => r.device_description_id)).toEqual([39, 40]);
  });

  it('is empty without a Setup description', () => {
    expect(setupComponentRows({ setup_descriptions: null })).toEqual([]);
  });
});

describe('detailsFormKlassIds', () => {
  it('lists the shown Details forms in the order of the Details tab', () => {
    const dd = {
      type: 'device_description',
      ontologies: [
        { index: 1, segments: [{ segment_klass_id: 34 }] },
        { index: 0, segments: [{ segment_klass_id: 1 }, { segment_klass_id: 37 }] },
      ],
    };

    expect(detailsFormKlassIds(dd, klasses)).toEqual(['37', '34']);
  });

  it('leaves out unticked forms, as the Details tab does', () => {
    const dd = {
      type: 'device_description',
      ontologies: [{ segments: [{ segment_klass_id: 37, show: false }, { segment_klass_id: 34, show: null }] }],
    };

    expect(detailsFormKlassIds(dd, klasses)).toEqual([]);
  });
});

describe('shownSegments', () => {
  const component = (segments, ontologies) => ({ type: 'device_description', segments, ontologies });

  it('returns the saved Details segments in the order of its Details tab', () => {
    const dd = component(
      [{ id: 10, segment_klass_id: 1 }, { id: 12, segment_klass_id: 34 }, { id: 13, segment_klass_id: 37 }],
      [{ segments: [{ segment_klass_id: 1 }, { segment_klass_id: 37 }, { segment_klass_id: 34 }] }],
    );

    expect(shownSegments(dd, klasses).map((s) => s.id)).toEqual([13, 12]);
  });

  it('ignores ontologies marked as deleted', () => {
    const dd = component([{ id: 12, segment_klass_id: 34 }], [{ is_deleted: true, segments: [{ segment_klass_id: 34 }] }]);

    expect(shownSegments(dd, klasses)).toEqual([]);
  });
});

describe('linkedElsewhere', () => {
  const segments = [
    segment(37, 'TEM (VOCA)', { general: { key: 'general', label: 'General', links: ['39'] } }),
    segment(34, 'Oven', { heating: { key: 'heating', links: [] } }),
  ];

  it('names the form and layer of another shown form that links the key', () => {
    expect(linkedElsewhere(setupOf([], segments), 34, '39', klasses)).toEqual('TEM (VOCA) › General');
  });

  it('ignores the asking form itself and unlinked keys', () => {
    expect(linkedElsewhere(setupOf([], segments), 37, '39', klasses)).toBe(false);
    expect(linkedElsewhere(setupOf([], segments), 34, '40', klasses)).toBe(false);
  });

  it('counts a form of an ontology marked as deleted until the save', () => {
    const deleted = [{ is_deleted: true, segments: [{ segment_klass_id: 37 }] }, { segments: [{ segment_klass_id: 34 }] }];

    expect(linkedElsewhere(setupOf([], segments, deleted), 34, '39', klasses)).toEqual('TEM (VOCA) › General');
  });

  it('ignores a form the Details tab does not show', () => {
    const unticked = [{ segments: [{ segment_klass_id: 37, show: false }, { segment_klass_id: 34 }] }];

    expect(linkedElsewhere(setupOf([], segments, unticked), 34, '39', klasses)).toBe(false);
  });
});

describe('withoutLinks', () => {
  it('removes the keys from every layer and keeps the order of the rest', () => {
    const seg = segment(37, 'TEM', { a: { key: 'a', links: ['39', '40', '41'] }, b: { key: 'b', links: ['40'] } });

    const next = withoutLinks(seg, ['40']);

    expect(next.properties.layers.a.links).toEqual(['39', '41']);
    expect(next.properties.layers.b.links).toEqual([]);
  });

  it('leaves a segment without those keys untouched', () => {
    const seg = segment(37, 'TEM', { a: { key: 'a', links: ['39'] } });

    expect(withoutLinks(seg, ['40'])).toBe(seg);
  });
});

describe('tidyLinks', () => {
  const rows = [row(39), row(40)];

  it('keeps each component once: the first link in Details tab and layer order stays', () => {
    // The Details tab shows TEM (37) before Oven (34); TEM's layer c comes before its layer a.
    const segments = [
      segment(34, 'Oven', { b: { key: 'b', position: 10, links: ['39', '40'] } }),
      segment(37, 'TEM', { a: { key: 'a', position: 20, links: ['40'] }, c: { key: 'c', position: 10, links: ['40'] } }),
    ];

    expect(linksOf(tidyLinks(setupOf(rows, segments), klasses))).toEqual([[['39']], [[], ['40']]]);
  });

  it('drops the links of an unticked form', () => {
    const segments = [segment(37, 'TEM', { a: { key: 'a', links: ['39'] } })];
    const unticked = [{ segments: [{ segment_klass_id: 37, show: false }] }];

    expect(linksOf(tidyLinks(setupOf(rows, segments, unticked), klasses))).toEqual([[[]]]);
  });

  it('keeps the links of an ontology marked as deleted, so an undo brings them back', () => {
    const segments = [segment(37, 'TEM', { a: { key: 'a', links: ['39'] } })];
    const deleted = [{ is_deleted: true, segments: [{ segment_klass_id: 37 }] }];

    expect(tidyLinks(setupOf(rows, segments, deleted), klasses)).toBe(null);
  });

  it('drops links to removed devices also in a form the Details tab does not show', () => {
    const segments = [segment(99, 'Gone', { g: { key: 'g', links: ['39', '41'] } })];
    const ontologies = [{ segments: [{ segment_klass_id: 99 }] }];

    expect(linksOf(tidyLinks(setupOf(rows, segments, ontologies), klasses))).toEqual([[['39']]]);
  });

  it('leaves the links of a form whose klass is not loaded, and does not count them', () => {
    const segments = [
      segment(99, 'Gone', { g: { key: 'g', links: ['39'] } }),
      segment(37, 'TEM', { a: { key: 'a', links: ['39'] } }),
    ];
    const ontologies = [{ segments: [{ segment_klass_id: 99 }, { segment_klass_id: 37 }] }];

    expect(tidyLinks(setupOf(rows, segments, ontologies), klasses)).toBe(null);
  });

  it('drops links to devices no longer in the Setup description', () => {
    const segments = [segment(37, 'TEM', { a: { key: 'a', links: ['39', '41'] } })];

    expect(linksOf(tidyLinks(setupOf(rows, segments), klasses))).toEqual([[['39']]]);
  });

  it('drops every link of a device description that is not a setup', () => {
    const segments = [segment(37, 'TEM', { a: { key: 'a', links: ['39'] } })];
    const component = { ...setupOf(rows, segments), device_class: 'component' };

    expect(linksOf(tidyLinks(component, klasses))).toEqual([[[]]]);
  });

  it('returns null when the links are already tidy, or the klasses are not loaded', () => {
    const segments = [segment(37, 'TEM', { a: { key: 'a', links: ['39'] } })];

    expect(tidyLinks(setupOf(rows, segments), klasses)).toBe(null);
    expect(tidyLinks(setupOf([], segments), [])).toBe(null);
  });
});

describe('setupLayerLinks', () => {
  it('offers the Setup description components by short label and keys them by id', () => {
    const setup = setupOf([row(39, 'CHI-Dev3'), row(40, 'CHI-Dev4')], []);

    const links = setupLayerLinks(() => setup)(37);

    expect(links.label).toEqual('Link Component');
    expect(links.options).toEqual([{ key: '39', label: 'CHI-Dev3' }, { key: '40', label: 'CHI-Dev4' }]);
  });

  it('gives each form the same object, which checks the current setup', () => {
    let setup = setupOf([row(39)], []);
    const forKlass = setupLayerLinks(() => setup);
    const links = forKlass(34);

    setup = setupOf([row(39)], [segment(37, 'TEM', { a: { key: 'a', label: 'General', links: ['39'] } })]);

    expect(forKlass('34')).toBe(links);
    expect(typeof links.isLinkedElsewhere).toEqual('function');
  });

  it('still draws existing links when the setup has no components', () => {
    const links = setupLayerLinks(() => ({ setup_descriptions: null, segments: [] }))(37);

    expect(links.options).toEqual([]);
    expect(typeof links.render).toEqual('function');
  });
});

describe('keepLinksUnique', () => {
  const tem = () => segment(37, 'TEM', { a: { key: 'a', label: 'General', links: [] } });
  const setupWith = (temSegment) => setupOf([row(39, 'CHI-Dev3'), row(40, 'CHI-Dev4')], [
    temSegment,
    segment(34, 'Oven', { b: { key: 'b', label: 'Heating', links: ['39'] } }),
  ]);

  it('drops links another form holds now and links to components no longer in the setup', () => {
    const current = tem();
    const setup = setupWith(current);
    const restored = segment(37, 'TEM', { a: { key: 'a', links: ['39', '40', '41'] } });

    const { segment: next, messages } = keepLinksUnique(setup, restored, current.properties, klasses);

    expect(next.properties.layers.a.links).toEqual(['40']);
    expect(messages).toEqual([
      'CHI-Dev3 was not restored: it is linked in Oven › Heating.',
      'Device 41 was not restored: it is no longer in the Setup description.',
    ]);
  });

  it('checks against the links before the restore when the form was restored in place', () => {
    // GenericSGDetails overwrites the stored form's properties, then asks with the old ones.
    const current = tem();
    const setup = setupWith(current);
    const previous = current.properties;
    current.properties = { layers: { a: { key: 'a', label: 'General', links: ['39'] } } };

    const { segment: next, messages } = keepLinksUnique(setup, current, previous, klasses);

    expect(next.properties.layers.a.links).toEqual([]);
    expect(messages).toEqual(['CHI-Dev3 was not restored: it is linked in Oven › Heating.']);
  });

  it('leaves the links the form held before, as when a single field is restored', () => {
    const current = segment(37, 'TEM', { a: { key: 'a', label: 'General', links: ['39'] } });
    const restored = segment(37, 'TEM', { a: { key: 'a', links: ['39'] } });

    const result = keepLinksUnique(setupWith(current), restored, current.properties, klasses);

    expect(result.segment).toBe(restored);
    expect(result.messages).toEqual([]);
  });

  it('applies a revision without conflicts unchanged', () => {
    const current = tem();
    const restored = segment(37, 'TEM', { a: { key: 'a', links: ['40'] } });

    const result = keepLinksUnique(setupWith(current), restored, current.properties, klasses);

    expect(result.segment).toBe(restored);
    expect(result.messages).toEqual([]);
  });
});

describe('componentFromAnswer', () => {
  const failure = (answer) => {
    try {
      componentFromAnswer(40, answer);
    } catch (error) {
      return error.unavailable ? 'unavailable' : 'failed';
    }
    return 'loaded';
  };

  it('builds the component from a successful answer', () => {
    const component = componentFromAnswer(40, { status: 200, json: { device_description: { id: 40, name: 'Dev4' } } });

    expect(component.id).toEqual(40);
  });

  it('calls a component unavailable only when it is gone or not readable', () => {
    expect(failure({ status: 401, json: { error: '401 Unauthorized' } })).toEqual('unavailable');
    expect(failure({ status: 403, json: { error: 'Forbidden' } })).toEqual('unavailable');
    expect(failure({ status: 404, json: { error: '404 Not Found' } })).toEqual('unavailable');
  });

  it('treats server errors, unreadable bodies and network failures as retryable', () => {
    expect(failure({ status: 500, json: { error: 'Internal Server Error' } })).toEqual('failed');
    expect(failure({ status: 502, json: null })).toEqual('failed');
    expect(failure({ status: 200, json: { error: 'odd' } })).toEqual('failed');
    expect(failure(undefined)).toEqual('failed');
  });
});
