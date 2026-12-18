# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::DeviceDescriptions::Update do
  let(:user) { create(:user) }
  let(:collection) { create(:collection, user_id: user.id) }
  let(:device_description) do
    create(:device_description, name: 'A', collection_id: collection.id, created_by: user.id)
  end
  let(:segment_klass) { create(:segment_klass, created_by: user.id) }
  let(:name_field) do
    {
      field: 'device_name', type: 'text', label: 'Device name', value: '',
      is_voc: true, source: 'Element', identifier: 'element-name'
    }
  end
  let(:segment_params) do
    {
      segment_klass_id: segment_klass.id,
      properties: { layers: { general: { key: 'general', position: 10, fields: [name_field] } } },
    }.deep_stringify_keys
  end

  def segment_field_value
    device_description.reload.segments.first.properties.dig('layers', 'general', 'fields', 0, 'value')
  end

  context 'when the name changes in the same save as the segments' do
    let(:params) { ActiveSupport::HashWithIndifferentAccess.new(name: 'B', segments: [segment_params]) }

    it 'fills the segment vocabulary with the new name' do
      described_class.new(params, device_description, user).execute

      expect(segment_field_value).to eq('B')
    end
  end

  context 'when a later save submits no segments' do
    before do
      described_class.new(
        ActiveSupport::HashWithIndifferentAccess.new(segments: [segment_params]), device_description, user
      ).execute
    end

    it 'still refreshes the segment vocabularies' do
      described_class.new(ActiveSupport::HashWithIndifferentAccess.new(name: 'C'), device_description, user).execute

      expect(segment_field_value).to eq('C')
    end
  end

  context 'when a new segment equals a stored segment of another klass at the same position' do
    let(:other_klass) { create(:segment_klass, created_by: user.id) }
    let(:layers) do
      note = { field: 'note', type: 'text', label: 'Note', value: 'x' }
      { general: { key: 'general', position: 10, fields: [note] } }.deep_stringify_keys
    end

    before do
      create(:segment, element: device_description, segment_klass: other_klass, created_by: user.id,
                       properties: { 'layers' => layers })
    end

    it 'saves the new segment' do
      params = ActiveSupport::HashWithIndifferentAccess.new(
        segments: [{ 'segment_klass_id' => segment_klass.id, 'properties' => { 'layers' => layers } }],
      )
      described_class.new(params, device_description, user).execute

      expect(device_description.reload.segments.map(&:segment_klass_id)).to include(segment_klass.id)
    end
  end

  context 'when an ontology is deleted' do
    let(:other_device_description) do
      create(:device_description, collection_id: collection.id, created_by: user.id)
    end
    let!(:own_segment) do
      create(:segment, element: device_description, segment_klass: segment_klass, created_by: user.id)
    end
    let!(:other_segment) do
      create(:segment, element: other_device_description, segment_klass: segment_klass, created_by: user.id)
    end
    let(:params) do
      ActiveSupport::HashWithIndifferentAccess.new(
        ontologies: [{ is_deleted: true, segments: [{ segment_klass_id: segment_klass.id }] }],
      )
    end

    before { described_class.new(params, device_description, user).execute }

    it 'soft-deletes the segments of this device description' do
      expect(Labimotion::Segment.with_deleted.find(own_segment.id).deleted_at).to be_present
    end

    it 'keeps the segments of other elements using the same klass' do
      expect(Labimotion::Segment.find(other_segment.id).deleted_at).to be_nil
    end
  end

  context 'when an ontology is deleted and the save fails' do
    let!(:own_segment) do
      create(:segment, element: device_description, segment_klass: segment_klass, created_by: user.id)
    end
    let(:params) do
      ActiveSupport::HashWithIndifferentAccess.new(
        ontologies: [{ is_deleted: true, segments: [{ segment_klass_id: segment_klass.id }] }],
      )
    end

    before do
      allow(device_description).to receive(:save_segments).and_raise(ActiveRecord::RecordInvalid)
      allow(device_description).to receive(:destroy_segments).and_call_original
    end

    # Destroying a segment deletes its upload files, which the rollback cannot restore.
    it 'does not destroy the segment' do
      expect { described_class.new(params, device_description, user).execute }
        .to raise_error(ActiveRecord::RecordInvalid)
      expect(device_description).not_to have_received(:destroy_segments)
      expect(Labimotion::Segment.find(own_segment.id).deleted_at).to be_nil
    end
  end

  context 'when an ontology is deleted while another one still lists its segment klass' do
    let!(:own_segment) do
      create(:segment, element: device_description, segment_klass: segment_klass, created_by: user.id)
    end
    let(:params) do
      ActiveSupport::HashWithIndifferentAccess.new(
        ontologies: [
          { is_deleted: true, segments: [{ segment_klass_id: segment_klass.id }] },
          { segments: [{ segment_klass_id: segment_klass.id }] },
        ],
      )
    end

    before { described_class.new(params, device_description, user).execute }

    it 'keeps the segment' do
      expect(Labimotion::Segment.find(own_segment.id).deleted_at).to be_nil
    end

    it 'keeps only the ontology that was not deleted' do
      expect(device_description.reload.ontologies.size).to eq(1)
    end
  end

  context 'when a stored segment has u_flag false' do
    let(:layers) do
      note = { field: 'note', type: 'text', label: 'Note', value: '' }
      { general: { key: 'general', position: 10, fields: [note] } }.deep_stringify_keys
    end
    let!(:segment) do
      create(:segment, element: device_description, segment_klass: segment_klass, created_by: user.id,
                       properties: { 'layers' => layers, 'u_flag' => false })
    end

    def save_layers(submitted_layers)
      params = ActiveSupport::HashWithIndifferentAccess.new(
        segments: [{ 'id' => segment.id, 'segment_klass_id' => segment_klass.id,
                     'properties' => { 'layers' => submitted_layers, 'u_flag' => false } }],
      )
      described_class.new(params, device_description, user).execute
      segment.reload.properties
    end

    it 'saves an edited segment without u_flag' do
      edited = layers.deep_dup
      edited['general']['fields'][0]['value'] = 'typed'

      expect(save_layers(edited)).not_to have_key('u_flag')
    end

    it 'keeps u_flag false on a segment whose layers did not change' do
      expect(save_layers(layers)['u_flag']).to be(false)
    end
  end
end
