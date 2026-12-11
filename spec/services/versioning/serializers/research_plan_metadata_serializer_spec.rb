# frozen_string_literal: true

require 'rails_helper'

# POST /research_plan_metadata takes alternate_identifier, related_identifier, description, geo_location and
# funding_reference without a type and stores them as sent; the History of the research plan shows their versions.
RSpec.describe Versioning::Serializers::ResearchPlanMetadataSerializer do
  let(:user) { create(:person) }
  let(:research_plan) { create(:research_plan, creator: user) }
  let(:metadata) { as_request { create(:research_plan_metadata, research_plan: research_plan) } }

  def versions_of(field)
    record = ResearchPlanMetadata.with_log_data.find(metadata.id)
    described_class.call(record, ['Metadata']).filter_map { |entry| entry[:changes][field] }
  end

  {
    'description' => ['A text', ['A text', nil], { 'description' => 'A', 'descriptionType' => 'Abstract' }],
    'funding_reference' => ['A funder', [nil]],
    'geo_location' => [
      { 'geoLocationPoint' => { 'pointLatitude' => '1' } }, [nil], ['x'],
      [{ 'geoLocationPoint' => nil }], [{ 'geoLocationPoint' => 'x' }]
    ],
  }.each do |field, values|
    values.each do |value|
      it "serializes the versions of #{field} stored as #{value.to_json}" do
        as_request { metadata.update!(field => value) }

        expect { versions_of(field) }.not_to raise_error
      end
    end
  end

  it 'serializes the versions of descriptions and geolocations' do
    as_request do
      metadata.update!(
        description: [{ 'description' => 'B', 'descriptionType' => 'Abstract' }],
        geo_location: [{ 'geoLocationPoint' => { 'pointLatitude' => '2', 'pointLongitude' => '3' } }],
      )
    end

    expect(versions_of('description').last[:new_value].flatten.pluck(:content)).to include('B')
    expect(versions_of('geo_location').last[:new_value].flatten.pluck(:content)).to eq(%w[2 3])
  end
end
