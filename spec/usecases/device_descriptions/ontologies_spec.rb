# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::DeviceDescriptions::Ontologies do
  let(:user) { create(:user) }
  let(:element_klass) do
    create(:element_klass, name: 'device_description', label: 'Device Description', is_generic: false,
                           created_by: user.id)
  end
  let(:ontology) do
    {
      'id' => 'chmo:class:http://purl.obolibrary.org/obo/CHMO_0000080',
      'label' => 'transmission electron microscopy',
      'short_form' => 'CHMO_0000080',
    }
  end
  let(:property_term) do
    {
      'id' => 'ncit:class:http://purl.obolibrary.org/obo/NCIT_C218682',
      'label' => 'Device Manufacturer Name',
      'short_form' => 'NCIT_C218682',
    }
  end
  let(:release) do
    {
      'layers' => {
        'ontology' => {
          'key' => 'ontology',
          'fields' => [{ 'field' => 'ontology_one', 'type' => 'text', 'label' => 'Ontology', 'ontology' => ontology }],
        },
        'general' => {
          'key' => 'general',
          'fields' => [
            { 'field' => 'device_manufacturer_name', 'type' => 'text', 'label' => 'Manufacturer',
              'is_voc' => true, 'ontology' => property_term },
          ],
        },
      },
    }
  end

  def segment_klass_placed(tab)
    create(:segment_klass, label: "placed in '#{tab}'", element_klass: element_klass, created_by: user.id,
                           is_active: true, uuid: SecureRandom.uuid, properties_release: release,
                           metadata: { 'element' => { 'tab' => tab, 'type' => '' } })
  end

  it 'offers ontologies only from segment klasses placed in the Details tab' do
    details = segment_klass_placed('detail')
    segment_klass_placed('properties')
    segment_klass_placed('')

    result = described_class.new.execute

    expect(result.pluck('segment_ids')).to eq([[details.id]])
  end

  it 'offers only the terms of the ontology layer' do
    segment_klass_placed('detail')

    result = described_class.new.execute

    expect(result.pluck('short_form')).to eq(['CHMO_0000080'])
  end

  it 'reads the placement from the released metadata' do
    released_details = segment_klass_placed('')
    Labimotion::SegmentKlassesRevision.create!(
      segment_klass_id: released_details.id, uuid: released_details.uuid,
      properties_release: release, metadata: { 'element' => { 'tab' => 'detail', 'type' => '' } },
      released_by: user.id
    )

    result = described_class.new.execute

    expect(result.pluck('segment_ids')).to eq([[released_details.id]])
  end
end
