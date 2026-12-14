# frozen_string_literal: true

require 'rails_helper'

describe Chemotion::VersionAPI do
  include_context 'api request authorization context'
  let(:my_instance) { instance_double(ElementPolicy) }

  before do
    allow(ElementPolicy).to receive(:new).and_return(my_instance)
    allow(my_instance).to receive_messages(read?: true, update?: true)
  end

  describe 'GET /api/v1/versions/samples/:id' do
    let(:sample) { create(:sample) }

    before do
      get "/api/v1/versions/samples/#{sample.id}"
    end

    it 'returns 200 status code' do
      expect(response.status).to eq 200
    end

    it 'returns history size 1' do
      expect(response.header['X-Total']).to eq '1'
    end
  end

  describe 'GET /api/v1/versions/reactions/:id' do
    let(:reaction) { create(:reaction) }

    before do
      get "/api/v1/versions/reactions/#{reaction.id}"
    end

    it 'returns 200 status code' do
      expect(response.status).to eq 200
    end

    it 'returns history size 1' do
      expect(response.header['X-Total']).to eq '1'
    end
  end

  describe 'GET /api/v1/versions/reactions/:id with a material whose sample is gone' do
    let(:reaction) { create(:reaction) }

    before do
      create(:reactions_starting_material_sample, reaction: reaction, sample: create(:sample))
        .update_columns(sample_id: 0) # rubocop:disable Rails/SkipsModelValidations
      get "/api/v1/versions/reactions/#{reaction.id}"
    end

    it 'returns the history of the reaction' do
      expect(response.status).to eq 200
    end
  end

  describe 'GET /api/v1/versions/research_plans/:id' do
    let(:research_plan) { create(:research_plan) }

    before do
      get "/api/v1/versions/research_plans/#{research_plan.id}"
    end

    it 'returns 200 status code' do
      expect(response.status).to eq 200
    end

    it 'returns history size 1' do
      expect(response.header['X-Total']).to eq '1'
    end
  end

  describe 'GET /api/v1/versions/screens/:id' do
    let(:container) { create(:container, :with_analysis) }
    let(:screen) { create(:screen, container: container) }

    before do
      get "/api/v1/versions/screens/#{screen.id}"
    end

    it 'returns 200 status code' do
      expect(response.status).to eq 200
    end

    it 'returns history size 1' do
      expect(response.header['X-Total']).to eq '1'
    end
  end

  describe 'GET /api/v1/versions/wellplates/:id' do
    let(:container) { create(:container, :with_analysis) }
    let(:wellplate) { create(:wellplate, :with_wells, container: container) }

    before do
      get "/api/v1/versions/wellplates/#{wellplate.id}"
    end

    it 'returns 200 status code' do
      expect(response.status).to eq 200
    end

    it 'returns history size 1' do
      expect(response.header['X-Total']).to eq '1'
    end
  end

  describe 'GET /api/v1/versions/wellplates/:id with a well without position' do
    let(:wellplate) { create(:wellplate, :with_wells) }

    before do
      wellplate.wells.first.update_columns(position_x: nil, position_y: nil) # rubocop:disable Rails/SkipsModelValidations
      get "/api/v1/versions/wellplates/#{wellplate.id}"
    end

    it 'returns the history' do
      expect(response.status).to eq 200
    end
  end

  describe 'GET /api/v1/versions/device_descriptions/:id' do
    let(:device_description) { create(:device_description, creator: create(:person)) }

    it 'returns the history of a device description without container' do
      device_description.container.destroy!
      get "/api/v1/versions/device_descriptions/#{device_description.id}"

      expect(response.status).to eq 200
    end
  end

  describe 'GET /api/v1/versions/reactions/:id with a solvent without molecule or names' do
    # POST /samples saves a sample without molecule when it has neither molfile nor molecule_id, and name and
    # external label are optional; the history names a solvent by name, external label or molecule.
    let(:reaction) { create(:reaction) }
    let(:solvent) { create(:sample) }

    it 'returns the history of the reaction' do
      ReactionsSolventSample.create!(reaction: reaction, sample: solvent, equivalent: 1)
      solvent.update_columns(molecule_id: nil, name: nil, external_label: nil) # rubocop:disable Rails/SkipsModelValidations
      get "/api/v1/versions/reactions/#{reaction.id}"

      expect(response.status).to eq 200
    end
  end

  describe 'GET /api/v1/versions/screens/:id without container' do
    let(:screen) { create(:screen) }

    it 'returns the history of a screen without container' do
      get "/api/v1/versions/screens/#{screen.id}"

      expect(response.status).to eq 200
    end
  end

  describe 'POST /api/v1/versions/revert' do
    let(:old_name) { 'Sample 1' }
    let(:sample) { create(:sample, name: old_name) }
    let(:params) do
      {
        changes: [{ db_id: sample.id, klass_name: 'Sample', fields: [] }],
      }
    end

    before do
      sample.name = 'wrong name'
      sample.save!
      params[:changes][0][:fields].append({ value: old_name, name: 'name' })
      post '/api/v1/versions/revert', params: params
    end

    it 'returns 201 status code' do
      expect(response.status).to eq 201
    end

    it 'Sample name is reverted' do
      expect(Sample.find(sample.id).name).to eq old_name
    end
  end

  describe 'POST /api/v1/versions/revert permissions' do
    let(:other_collection) { create(:collection, user: create(:person)) }
    let(:sample) { create(:sample, name: 'current', collections: [other_collection]) }

    before do
      allow(ElementPolicy).to receive(:new).and_call_original
      post '/api/v1/versions/revert',
           params: { changes: [{ db_id: sample.id, klass_name: 'Sample', fields: [{ name: 'name', value: 'old' }] }] }
    end

    it 'requires edit permission on the element' do
      expect(response.status).to eq 401
      expect(sample.reload.name).to eq 'current'
    end
  end

  describe 'POST /api/v1/versions/revert with a value from GET /api/v1/versions' do
    let!(:sample) do
      create(:sample, name: 'first', boiling_point: 1.0..2.0, collections: [create(:collection, user: user)])
    end

    before do
      allow(ElementPolicy).to receive(:new).and_call_original
      as_request { sample.update!(name: 'second', boiling_point: 3.0..4.0) }
    end

    it 'accepts the revertible values the History rendered' do
      get "/api/v1/versions/samples/#{sample.id}"
      changes = JSON.parse(response.body)['versions'].first['changes']
      fields = changes.find { |change| change['klass_name'] == 'Sample' }['fields']
      reverted = %w[name boiling_point].map { |name| { name: name, value: fields[name]['revertible_value'] } }
      changes = [{ db_id: sample.id, klass_name: 'Sample', fields: reverted }]
      post '/api/v1/versions/revert', params: { changes: changes.to_json }, as: :json

      expect(response.status).to eq 201
      expect(sample.reload.name).to eq 'first'
    end
  end
end
