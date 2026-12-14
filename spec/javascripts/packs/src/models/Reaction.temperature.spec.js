/* global describe, it */
import expect from 'expect';
import Reaction from 'src/models/Reaction';

// PUT /reactions takes temperature as a Hash and stores its data as sent (Reaction#before_save only walks
// an array), so data can be an object or hold null points. The Scheme tab shows temperature_display.
describe('Reaction#temperature_display with temperature data of another shape', () => {
  const display = (data) => {
    const reaction = Reaction.buildEmpty(1);
    reaction.temperature = { valueUnit: '°C', userText: '', data };
    return reaction.temperature_display;
  };

  it('shows nothing for data that is not a list', () => {
    expect(display({})).toEqual('');
    expect(display(null)).toEqual('');
  });

  it('leaves null points out', () => {
    expect(display([null, { time: '00:00:00', value: '20' }, { time: '00:10:00', value: '25' }])).toEqual('20 ~ 25');
  });

  it('converts the unit of temperature data that is not a list or holds null points', () => {
    const reaction = Reaction.buildEmpty(1);
    reaction.temperature = { valueUnit: '°C', userText: '', data: {} };
    expect(() => reaction.convertTemperature('K')).not.toThrow();
    reaction.temperature = { valueUnit: '°C', userText: '', data: [null, { time: '00:00:00', value: '0' }] };
    expect(reaction.convertTemperature('K').data[1].value).toEqual('273.15');
  });
});
