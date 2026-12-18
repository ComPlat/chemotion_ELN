import expect from 'expect';
import { describe, it } from 'mocha';
import { groupKeyOrEmpty } from 'src/apps/mydb/elements/list/deviceDescriptions/DeviceDescriptionList';

describe('groupKeyOrEmpty', () => {
  it('groups a field that was never filled in (null) as [empty]', () => {
    expect(groupKeyOrEmpty(null)).toEqual('[empty]');
  });

  it('groups a missing or blank field as [empty]', () => {
    expect([groupKeyOrEmpty(undefined), groupKeyOrEmpty('')]).toEqual(['[empty]', '[empty]']);
  });

  it('keeps a filled-in value, also a numeric id', () => {
    expect([groupKeyOrEmpty('SN-42'), groupKeyOrEmpty(7)]).toEqual(['SN-42', 7]);
  });
});
