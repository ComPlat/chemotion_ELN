# frozen_string_literal: true

require 'rails_helper'

# Reverting a field writes the revertible value the history offers back through the record type's reverter, so
# that value has to be the stored one, not what the History tab displays.
RSpec.describe 'History revert round trips' do # rubocop:disable RSpec/DescribeClass
  let(:user) { create(:person) }

  # Edits the record within a request, then reverts the field to the value the history offers.
  def round_trip(record, serializer, reverter, field, edit)
    as_request { record.update!(edit) }
    history = serializer.call(record.class.with_log_data.find(record.id), ['History'])
    change = history.filter_map { |entry| entry[:changes][field] }.last
    reverter.call('db_id' => record.id, 'fields' => [{ 'name' => field, 'value' => change[:revertible_value] }])
    record.reload
  end

  [nil, {}].each do |previous|
    it "reverts environmental conditions back to the stored #{previous.inspect}" do
      reaction = create(:reaction, environment: previous)
      stored = reaction.reload.environment.deep_dup
      round_trip(reaction, Versioning::Serializers::ReactionSerializer, Versioning::Reverters::ReactionReverter,
                 'environment', environment: { 'temperature' => { 'value' => '22', 'unit' => '°C' } })

      expect(reaction.environment).to eq stored
    end
  end

  it 'reverts a reaction material position to the stored value' do
    material = create(:reactions_sample, position: 2)
    round_trip(material, Versioning::Serializers::ReactionsSampleSerializer,
               Versioning::Reverters::ReactionsSampleReverter, 'position', position: 3)

    expect(material.position).to eq 2
  end

  it 'reverts well readouts to the stored array' do
    readouts = [{ 'value' => '1', 'unit' => 'mM' }]
    well = create(:well, readouts: readouts)
    round_trip(well, Versioning::Serializers::WellSerializer, Versioning::Reverters::WellReverter,
               'readouts', readouts: [{ 'value' => '2', 'unit' => 'mM' }])

    expect(well.readouts).to eq readouts
  end

  it 'reverts a sample boiling point range' do
    sample = create(:sample, boiling_point: 1.0..2.0)
    round_trip(sample, Versioning::Serializers::SampleSerializer, Versioning::Reverters::SampleReverter,
               'boiling_point', boiling_point: 3.0..4.0)

    expect(sample.boiling_point).to eq 1.0..2.0
  end

  # The real amount is the amount obtained of a product; nil is a product with no yield recorded yet.
  [0.1, nil].each do |previous|
    it "shows a sample real amount and reverts it to the stored #{previous.inspect}" do
      sample = create(:sample, real_amount_value: previous, real_amount_unit: 'g')
      round_trip(sample, Versioning::Serializers::SampleSerializer, Versioning::Reverters::SampleReverter,
                 'real_amount_value', real_amount_value: 0.412)

      expect([sample.real_amount_value, sample.real_amount_unit]).to eq [previous, 'g']
    end
  end

  it 'reverts boiling and melting points back to not set' do
    sample = create(:sample) # stores "not set" as the unbounded range
    not_set = sample.reload.boiling_point
    round_trip(sample, Versioning::Serializers::SampleSerializer, Versioning::Reverters::SampleReverter,
               'boiling_point', boiling_point: 3.0..4.0)

    expect(sample.boiling_point).to eq not_set
  end

  it 'reverts boiling and melting points back to NULL, as older rows store them' do
    sample = create(:sample)
    sample.update_columns(boiling_point: nil, melting_point: nil) # rubocop:disable Rails/SkipsModelValidations
    round_trip(sample, Versioning::Serializers::SampleSerializer, Versioning::Reverters::SampleReverter,
               'boiling_point', boiling_point: 3.0..4.0)
    round_trip(sample, Versioning::Serializers::SampleSerializer, Versioning::Reverters::SampleReverter,
               'melting_point', melting_point: 1.0..2.0)

    expect([sample.boiling_point, sample.melting_point]).to eq [nil, nil]
  end

  it 'reverts the label shown for a range together with the range' do
    sample = create(:sample, boiling_point: 1.0..2.0, xref: { 'boiling_point_label' => '1 – 2' },
                             collections: [create(:collection, user: user)])
    as_request { sample.update!(boiling_point: 3.0..4.0, xref: { 'boiling_point_label' => '3 – 4' }) }
    history = Versioning::Serializers::SampleSerializer.call(Sample.with_log_data.find(sample.id))
    change = history.filter_map { |entry| entry[:changes]['boiling_point'] }.last
    fields = [{ 'name' => 'boiling_point', 'value' => change[:revertible_value] }] +
             change.fetch(:linked_revertible_values, {}).map { |name, value| { 'name' => name, 'value' => value } }
    revert = { 'klass_name' => 'Sample', 'db_id' => sample.id, 'fields' => fields }

    expect(VersionRevertPolicy.new(user, [revert]).allowed?).to be true
    Versioning::Reverters::SampleReverter.call(revert)
    expect([sample.reload.boiling_point, sample.xref['boiling_point_label']]).to eq [1.0..2.0, '1 – 2']
  end

  it 'reverts an empty range to not set rather than parsing it' do
    sample = create(:sample)
    sample.update_columns(melting_point: 'empty') # rubocop:disable Rails/SkipsModelValidations
    round_trip(sample, Versioning::Serializers::SampleSerializer, Versioning::Reverters::SampleReverter,
               'melting_point', melting_point: 1.0..2.0)

    expect(sample.melting_point).to be_nil
  end

  it 'reverts container hyperlinks to the stored JSON' do
    links = ['https://example.org/search?q=#{term}'].to_json # rubocop:disable Lint/InterpolationCheck
    container = create(:container, extended_metadata: { 'hyperlinks' => links })
    round_trip(container, Versioning::Serializers::ContainerSerializer, Versioning::Reverters::ContainerReverter,
               'extended_metadata.hyperlinks', extended_metadata: { 'hyperlinks' => ['https://example.org'].to_json })

    expect(container.extended_metadata['hyperlinks']).to eq links
  end

  it 'reverts container hyperlinks back to an empty list when there were none' do
    container = create(:container, extended_metadata: { 'status' => 'Confirmed' })
    round_trip(container, Versioning::Serializers::ContainerSerializer, Versioning::Reverters::ContainerReverter,
               'extended_metadata.hyperlinks',
               extended_metadata: { 'status' => 'Confirmed', 'hyperlinks' => ['https://example.org'].to_json })

    expect(container.extended_metadata['hyperlinks']).to eq '[]'
    expect(JSON.parse(container.extended_metadata.fetch('hyperlinks', '[]'))).to eq []
  end

  it 'reverts container content back to an empty delta when there was none' do
    container = create(:container, extended_metadata: { 'status' => 'Confirmed' })
    round_trip(container, Versioning::Serializers::ContainerSerializer, Versioning::Reverters::ContainerReverter,
               'extended_metadata.content',
               extended_metadata: { 'status' => 'Confirmed', 'content' => '{"ops":[{"insert":"typed\\n"}]}' })

    expect(container.extended_metadata['content']).to eq '{"ops":[{"insert":""}]}'
  end

  it 'reverts device description setup descriptions to the stored hash' do
    setup = { 'setup' => [{ 'name' => 'Laser', 'description' => 'green' }] }
    device = create(:device_description, created_by: user.id, setup_descriptions: setup)
    round_trip(device, Versioning::Serializers::DeviceDescriptionSerializer,
               Versioning::Reverters::DeviceDescriptionReverter, 'setup_descriptions',
               setup_descriptions: { 'setup' => [{ 'name' => 'Lamp' }] })

    expect(device.setup_descriptions).to eq setup
  end

  it 'reverts chemical data to the stored array' do
    chemical_data = [{ 'safetySheetPath' => [{ 'merck_link' => 'x' }] }]
    chemical = create(:chemical, chemical_data: chemical_data)
    round_trip(chemical, Versioning::Serializers::ChemicalSerializer, Versioning::Reverters::ChemicalReverter,
               'chemical_data', chemical_data: [{ 'safetySheetPath' => [] }])

    expect(chemical.chemical_data).to eq chemical_data
  end

  it 'reverts device description operators and tags to the stored arrays' do
    operators = [{ 'name' => 'Operator A', 'email' => 'a@example.org' }]
    device = create(:device_description, created_by: user.id, operators: operators, general_tags: %w[first])
    round_trip(device, Versioning::Serializers::DeviceDescriptionSerializer,
               Versioning::Reverters::DeviceDescriptionReverter, 'operators', operators: [{ 'name' => 'B' }])
    round_trip(device, Versioning::Serializers::DeviceDescriptionSerializer,
               Versioning::Reverters::DeviceDescriptionReverter, 'general_tags', general_tags: %w[second])

    expect([device.operators, device.general_tags]).to eq [operators, %w[first]]
  end

  it 'reverts a blank json column to blank, not to a placeholder list' do
    device = create(:device_description, created_by: user.id, setup_descriptions: nil)
    round_trip(device, Versioning::Serializers::DeviceDescriptionSerializer,
               Versioning::Reverters::DeviceDescriptionReverter, 'setup_descriptions',
               setup_descriptions: { 'setup' => [{ 'name' => 'Laser' }] })
    chemical = create(:chemical, chemical_data: nil)
    round_trip(chemical, Versioning::Serializers::ChemicalSerializer, Versioning::Reverters::ChemicalReverter,
               'chemical_data', chemical_data: [{ 'safetySheetPath' => [] }])

    expect([device.setup_descriptions, chemical.chemical_data]).to eq [nil, nil]
  end

  it 'reverts a research plan metadata list to the stored array' do
    metadata = create(:research_plan_metadata, research_plan: create(:research_plan))
    stored = metadata.alternate_identifier
    round_trip(metadata, Versioning::Serializers::ResearchPlanMetadataSerializer,
               Versioning::Reverters::ResearchPlanMetadataReverter, 'alternate_identifier',
               alternate_identifier: [{ 'alternateIdentifier' => 'other', 'alternateIdentifierType' => 'URL' }])

    expect(metadata.alternate_identifier).to eq stored
  end

  it 'reverts the columns linked to a field together with it, and the policy accepts them' do
    sample = create(:sample, purity: 0.5, density: 1.0, collections: [create(:collection, user: user)])
    as_request { sample.update!(purity: 0.9, density: 2.0) }
    history = Versioning::Serializers::SampleSerializer.call(Sample.with_log_data.find(sample.id))
    change = history.filter_map { |entry| entry[:changes]['purity'] }.last
    fields = [{ 'name' => 'purity', 'value' => change[:revertible_value] }] +
             change[:linked_revertible_values].map { |name, value| { 'name' => name, 'value' => value } }
    revert = { 'klass_name' => 'Sample', 'db_id' => sample.id, 'fields' => fields }

    expect(VersionRevertPolicy.new(user, [revert]).allowed?).to be true
    Versioning::Reverters::SampleReverter.call(revert)
    expect([sample.reload.purity, sample.density]).to eq [0.5, 1.0]
  end

  it 'only links columns that changed in the same version, so later edits to them are kept' do
    sample = create(:sample, purity: 0.5, density: 1.0, collections: [create(:collection, user: user)])
    as_request { sample.update!(purity: 0.9) }
    as_request { sample.update!(density: 2.0) }
    history = Versioning::Serializers::SampleSerializer.call(Sample.with_log_data.find(sample.id))
    change = history.filter_map { |entry| entry[:changes]['purity'] }.last
    Versioning::Reverters::SampleReverter.call(
      'db_id' => sample.id, 'fields' => [{ 'name' => 'purity', 'value' => change[:revertible_value] }],
    )

    expect(change).not_to have_key(:linked_revertible_values)
    expect([sample.reload.purity, sample.density]).to eq [0.5, 2.0]
  end

  it 'does not link the structure columns to a change of the picture alone' do
    sample = create(:sample)
    as_request { sample.update!(sample_svg_file: "#{'a' * 128}.svg") }
    history = Versioning::Serializers::SampleSerializer.call(Sample.with_log_data.find(sample.id))
    change = history.filter_map { |entry| entry[:changes]['sample_svg_file'] }.last

    expect(change).not_to have_key(:linked_revertible_values)
  end

  it 'reverts one sub-key of a hash column to its stored value' do
    container = create(:container, extended_metadata: { 'status' => 'Confirmed', 'report' => 'true' })
    round_trip(container, Versioning::Serializers::ContainerSerializer, Versioning::Reverters::ContainerReverter,
               'extended_metadata.report', extended_metadata: { 'status' => 'Confirmed', 'report' => 'false' })

    expect(container.extended_metadata).to eq('status' => 'Confirmed', 'report' => 'true')
  end
end
