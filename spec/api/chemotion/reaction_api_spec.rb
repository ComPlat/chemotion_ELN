# frozen_string_literal: true

require 'rails_helper'

# rubocop:disable RSpec/IndexedLet, RSpec/MultipleExpectations, RSpec/MultipleMemoizedHelpers
describe Chemotion::ReactionAPI do
  include_context 'api request authorization context'

  let(:new_root_container) { create(:root_container) }
  let(:other_user) { create(:person) }

  def variation_entry(mass)
    { 'aux' => { 'gasType' => 'off' }, 'mass' => { 'value' => mass, 'unit' => 'g' } }
  end

  describe 'GET /api/v1/reactions' do
    let!(:collection1) do
      create(:collection, label: 'C1', user: user)
    end
    let!(:collection2) do
      create(:collection, label: 'C2', user: user)
    end
    let!(:reaction1) { create(:reaction, name: 'reaction1', collections: [collection1]) }
    let!(:reaction2) { create(:reaction, name: 'reaction2', collections: [collection1]) }
    let!(:reaction3) { create(:reaction, name: 'reaction3', collections: [collection2]) }

    context 'without params' do
      before { get '/api/v1/reactions' }

      it 'returns serialized (unshared) reactions roots of logged in user' do
        expect(response.status).to eq 200

        reactions = parsed_json_response['reactions']
        expect(reactions.pluck('id', 'name')).to contain_exactly(
          [reaction1.id, reaction1.name],
          [reaction2.id, reaction2.name],
          [reaction3.id, reaction3.name],
        )
        expect(reactions.first).to include(
          'id' => reaction3.id,
          'name' => reaction3.name,
          'type' => 'reaction',
          'tag' => include(
            'taggable_id' => reaction3.id,
            'taggable_type' => 'Reaction',
            'taggable_data' => include(
              'collection_labels' => include(
                'id' => collection2.id,
              ),
            ),
          ),
        )
      end
    end

    context 'without params, when a reaction is only in a group-owned collection' do
      let(:group) { create(:group, users: [user]) }
      let(:group_collection) { create(:collection, user: group) }
      let!(:group_reaction) { create(:reaction, name: 'group reaction', collections: [group_collection]) }

      it 'does not return it -- the "All" view is owner-only, not group-aware' do
        get '/api/v1/reactions'
        reactions = parsed_json_response['reactions']
        expect(reactions.pluck('id')).not_to include(group_reaction.id)
      end
    end

    context 'with ID of collection' do
      before { get '/api/v1/reactions', params: { collection_id: collection1.id } }

      it 'returns serialized reaction' do
        reactions = JSON.parse(response.body)['reactions']
        expect(reactions.pluck('id')).to eq([reaction2.id, reaction1.id])
      end
    end

    context 'with ID of a collection shared with the user' do
      let(:shared_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare.permission_level(:read_elements))
        end
      end
      let!(:shared_reaction) { create(:reaction, name: 'shared reaction', collections: [shared_collection]) }

      it 'returns the reaction from the shared collection' do
        get '/api/v1/reactions', params: { collection_id: shared_collection.id }
        reactions = JSON.parse(response.body)['reactions']
        expect(reactions.pluck('id')).to include(shared_reaction.id)
      end
    end

    context 'with ID of non-existing collection' do
      before { get '/api/v1/reactions', params: { collection_id: -1 } }

      it 'does not return reaction' do
        reactions = JSON.parse(response.body)['reactions']
        expect(reactions.size).to be(0)
      end
    end

    context 'with sort_column' do
      let(:collection) { create(:collection, user: user) }
      let(:reaction1) do
        build(
          :reaction,
          updated_at: Time.current,
          rxno: 'A',
          rinchi_short_key: 'C',
          collections: [collection],
          creator: user,
        )
      end
      let(:reaction2) do
        build(
          :reaction,
          updated_at: 1.minute.ago,
          rxno: 'C',
          rinchi_short_key: 'B',
          collections: [collection],
          creator: user,
        )
      end
      let(:reaction3) do
        build(
          :reaction,
          updated_at: 1.minute.from_now,
          rxno: 'B',
          rinchi_short_key: 'A',
          collections: [collection],
          creator: user,
        )
      end

      before do
        allow(reaction1).to receive(:generate_rinchis).and_return(nil)
        reaction1.save!
        allow(reaction2).to receive(:generate_rinchis).and_return(nil)
        reaction2.save!
        allow(reaction3).to receive(:generate_rinchis).and_return(nil)
        reaction3.save!
      end

      it 'returns sorted reactions per default by short_label' do
        get '/api/v1/reactions', params: { collection_id: collection.id }

        expect(JSON.parse(response.body)['reactions'].pluck('id')).to eq(
          [
            reaction3.id,
            reaction2.id,
            reaction1.id,
          ],
        )
      end

      it 'returns sorted reactions by updated_at' do
        get '/api/v1/reactions', params: { collection_id: collection.id, sort_column: 'created_at' }

        expect(JSON.parse(response.body)['reactions'].pluck('id')).to eq(
          [
            reaction3.id,
            reaction2.id,
            reaction1.id,
          ],
        )
      end

      it 'returns sorted reactions by rxno' do
        get '/api/v1/reactions', params: { collection_id: collection.id, sort_column: 'rxno' }

        expect(JSON.parse(response.body)['reactions'].pluck('id')).to eq(
          [
            reaction1.id,
            reaction3.id,
            reaction2.id,
          ],
        )
      end

      it 'returns sorted reactions by rinchi_short_key' do
        get '/api/v1/reactions', params: { collection_id: collection.id, sort_column: 'rinchi_short_key' }

        expect(JSON.parse(response.body)['reactions'].pluck('id')).to eq(
          [
            reaction3.id,
            reaction2.id,
            reaction1.id,
          ],
        )
      end

      it 'gives error for invalid value for sort_column' do
        get '/api/v1/reactions', params: { collection_id: collection.id, sort_column: 'not_allowed' }

        expect(response).to have_http_status(:bad_request)
        expect(JSON.parse(response.body)['error']).to eq('sort_column does not have a valid value')
      end
    end
  end

  describe 'GET /api/v1/reactions/:id' do
    context 'with appropriate permissions' do
      let(:collection1) do
        create(:collection, user: other_user).tap do |collection|
          create(
            :collection_share,
            shared_with: user,
            collection: collection,
            permission_level: CollectionShare.permission_level(:read_elements),
          )
        end
      end
      let(:reaction1) { create(:reaction, collections: [collection1]) }

      before do
        get "/api/v1/reactions/#{reaction1.id}"
      end

      it 'is allowed to read reaction' do
        expect(response).to have_http_status(:ok)
      end
    end

    context 'with inappropriate permissions' do
      let(:collection1) { create(:collection, user: other_user) }
      let(:reaction1) { create(:reaction, collections: [collection1]) }

      before do
        get "/api/v1/reactions/#{reaction1.id}"
      end

      it 'is not allowed to read reaction' do
        expect(response).to have_http_status(:unauthorized)
      end
    end
  end

  describe 'PUT /api/v1/reactions/:id/materials/:sample_id/equivalent' do
    let(:collection) { create(:collection, user: user) }
    let(:reaction) { create(:reaction, name: 'Saved reaction', collections: [collection]) }
    let(:sample) { create(:sample, sample_type: Sample::SAMPLE_TYPE_MIXTURE, collections: [collection]) }
    let!(:material) do
      create(:reactions_starting_material_sample, reaction: reaction, sample: sample, equivalent: 0.6)
    end
    let(:endpoint) { "/api/v1/reactions/#{reaction.id}/materials/#{sample.id}/equivalent" }

    it 'rejects a negative equivalent without changing the material' do
      put endpoint, params: { equivalent: -0.5 }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(material.reload.equivalent).to eq(0.6)
    end

    it 'keeps a server-side reference at one despite an unsaved client reference switch' do
      material.update!(reference: true, equivalent: 1)
      put endpoint, params: { equivalent: 0.5 }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(material.reload.equivalent).to eq(1)
      put endpoint, params: { equivalent: 1 }, as: :json
      expect(response).to have_http_status(:ok)
    end

    it 'rejects a numeric equivalent for a material governed by weight percentage' do
      material.update!(weight_percentage: 0.5, equivalent: nil)
      put endpoint, params: { equivalent: 0.5 }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(material.reload.equivalent).to be_nil
    end

    it 'rejects ordinary samples outside this mixture-specific endpoint' do
      sample.update!(sample_type: Sample::SAMPLE_TYPE_MICROMOLECULE)
      put endpoint, params: { equivalent: 0.5 }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
    end

    it 'rejects a product yield above 100 percent' do
      material.update!(type: 'ReactionsProductSample')
      put endpoint, params: { equivalent: 1.5 }, as: :json
      expect(response).to have_http_status(:unprocessable_entity)
      expect(ReactionsSample.find(material.id).equivalent).to eq(0.6)
    end

    it 'persists the edited equivalent and returns it on reaction reload' do
      put endpoint, params: { equivalent: 1.2 }, as: :json

      expect(response).to have_http_status(:ok)
      expect(material.reload.equivalent).to eq(1.2)

      get "/api/v1/reactions/#{reaction.id}"

      expect(parsed_json_response.dig('reaction', 'starting_materials').first['equivalent']).to eq(1.2)
    end

    it 'persists the reverse switch' do
      material.update!(equivalent: 1.2)

      put endpoint, params: { equivalent: 0.6 }, as: :json

      expect(response).to have_http_status(:ok)
      expect(material.reload.equivalent).to eq(0.6)
    end

    it 'does not save unrelated reaction fields or material associations' do
      other = create(:reactions_reactant_sample, reaction: reaction, equivalent: 2)
      original_material = material.reload.attributes.except('equivalent', 'updated_at')
      original_reaction = reaction.reload.attributes

      put endpoint, params: { equivalent: 1.2, name: 'Unsaved name', reference: true, coefficient: 5 }, as: :json

      expect(reaction.reload.attributes).to eq(original_reaction)
      expect(material.reload.attributes.except('equivalent', 'updated_at')).to eq(original_material)
      expect(other.reload.equivalent).to eq(2)
    end

    it 'rejects a sample that is not associated with this reaction' do
      unrelated = create(:reactions_starting_material_sample, equivalent: 0.3)

      put "/api/v1/reactions/#{reaction.id}/materials/#{unrelated.sample_id}/equivalent",
          params: { equivalent: 1.2 }, as: :json

      expect(response).to have_http_status(:not_found)
      expect(unrelated.reload.equivalent).to eq(0.3)
    end

    it 'requires update permission on the reaction' do
      other_collection = create(:collection, user: other_user)
      other_reaction = create(:reaction, collections: [other_collection])
      other_material = create(:reactions_starting_material_sample, reaction: other_reaction, equivalent: 0.6)

      put "/api/v1/reactions/#{other_reaction.id}/materials/#{other_material.sample_id}/equivalent",
          params: { equivalent: 1.2 }, as: :json

      expect(response).to have_http_status(:unauthorized)
      expect(other_material.reload.equivalent).to eq(0.6)
    end

    it 'rejects a missing equivalent without changing the association' do
      put endpoint, params: {}, as: :json

      expect(response).to have_http_status(:bad_request)
      expect(material.reload.equivalent).to eq(0.6)
    end

    it 'rejects a null equivalent with 422 without changing the association' do
      put endpoint, params: { equivalent: nil }, as: :json

      expect(response).to have_http_status(:unprocessable_entity)
      expect(material.reload.equivalent).to eq(0.6)
    end

    it 'accepts zero as a valid equivalent' do
      put endpoint, params: { equivalent: 0 }, as: :json

      expect(response).to have_http_status(:ok)
      expect(material.reload.equivalent).to eq(0)
    end
  end

  describe 'DELETE /api/v1/reactions' do
    context 'with valid parameters' do
      let(:collection1) { create(:collection, user_id: user.id) }
      let(:reaction1) { create(:reaction, name: 'test', created_by: user.id, collections: [collection1]) }
      let(:params) { { id: reaction1.id, collection_id: collection1.id } }

      before do
        delete "/api/v1/reactions/#{reaction1.id}", params: params
      end

      it 'is able to delete a reaction' do
        reaction_id = reaction1.id
        r = Reaction.find_by(name: 'test')
        expect(r).to be_nil
        a = CollectionsReaction.where(reaction_id: reaction_id)
        expect(a).to be_empty
        a = ReactionsProductSample.where(reaction_id: reaction_id)
        expect(a).to be_empty
        a = ReactionsReactantSample.where(reaction_id: reaction_id)
        expect(a).to be_empty
        a = ReactionsStartingMaterialSample.where(reaction_id: reaction_id)
        expect(a).to be_empty
      end
    end
  end

  describe 'PUT /api/v1/reactions' do
    let(:collection1) { create(:collection, label: 'Collection #1', user: user) }
    let(:sample1) { create(:sample, name: 'Sample 1', collections: [collection1]) }
    let(:sample2) { create(:sample, name: 'Sample 2', collections: [collection1]) }
    let(:sample3) { create(:sample, name: 'Sample 3', collections: [collection1]) }
    let(:sample4) { create(:sample, name: 'Sample 4', collections: [collection1]) }

    let(:reaction1) { create(:reaction, name: 'reaction1', collections: [collection1]) }
    let(:reaction_container) do
      {
        'name' => 'new',
        'attachments' => [],
        'is_deleted' => false,
        'is_new' => false,
        'containable_type' => 'Reaction',
        'containable_id' => reaction1.id,
        'description' => '',
        'container_type' => 'root',
        'extended_metadata' => {},
        'children' => [],
      }
    end

    before do
      ReactionsStartingMaterialSample.create!(
        reaction: reaction1, sample: sample1, reference: true, equivalent: 1,
      )
      ReactionsReactantSample.create!(
        reaction: reaction1, sample: sample2, equivalent: 2,
      )
      ReactionsProductSample.create!(
        reaction: reaction1, sample: sample3, equivalent: 1,
      )
      ReactionsProductSample.create!(
        reaction: reaction1, sample: sample4, equivalent: 1,
      )
    end

    context 'when saving a settled legacy mixture' do
      let(:stored_details) do
        {
          'reference_component_changed' => true,
          'previous_amount_g' => 10,
          'previous_amount_mol' => 0.04,
          'reference_relative_molecular_weight' => 250,
          'total_mixture_mass_g' => 10,
        }
      end
      let(:material_payload) do
        {
          'id' => sample3.id, 'is_new' => false, 'sample_type' => Sample::SAMPLE_TYPE_MIXTURE,
          'target_amount_value' => 0, 'target_amount_unit' => 'g',
          'real_amount_value' => 0.02, 'real_amount_unit' => 'mol', 'equivalent' => 0.02,
          'sample_details' => stored_details.merge(
            'reference_component_changed' => false,
            'reference_relative_molecular_weight' => 999,
          )
        }
      end
      let(:save_payload) do
        {
          container: reaction_container,
          materials: {
            starting_materials: [{ id: sample1.id, is_new: false, reference: true, equivalent: 1,
                                   target_amount_value: 1, target_amount_unit: 'mol' }],
            products: [material_payload],
          },
        }
      end

      before do
        sample3.update!(sample_type: Sample::SAMPLE_TYPE_MIXTURE, sample_details: stored_details)
        sample3.components.create!(
          position: 0,
          component_properties: {
            'molecule_id' => sample3.molecule_id,
            'reference' => true,
            'relative_molecular_weight' => 250,
            'amount_mol' => 0.02,
          },
        )
      end

      legacy_amount_cases = {
        'zero snapshot' => { previous_mass: 0, value: 0.02, unit: 'mol', mass: 5 },
        'locked molar amount' => { previous_mass: 10, value: 0.02, unit: 'mol', mass: 5 },
        'unlocked snapshot' => { previous_mass: 10, value: 10, unit: 'g', mass: 10 },
        'explicit zero' => { previous_mass: 10, value: 0, unit: 'mol', mass: 0 },
      }
      %w[target real].each do |amount_type|
        legacy_amount_cases.each do |scenario, quantities|
          it "persists the settled #{amount_type} #{scenario} across save and GET" do
            legacy_details = stored_details.merge('previous_amount_g' => quantities[:previous_mass])
            amounts = {
              'target_amount_value' => 0,
              'target_amount_unit' => 'g',
              'real_amount_value' => 0,
              'real_amount_unit' => 'g',
              "#{amount_type}_amount_value" => quantities[:value].zero? ? 0 : 0.02,
              "#{amount_type}_amount_unit" => 'mol',
            }
            sample3.update!(amounts.merge('sample_details' => legacy_details))
            component_ids = sample3.components.ids
            material_payload.merge!(amounts)
            material_payload["#{amount_type}_amount_value"] = quantities[:value]
            material_payload["#{amount_type}_amount_unit"] = quantities[:unit]

            put "/api/v1/reactions/#{reaction1.id}", params: save_payload, as: :json

            expect(response).to have_http_status(:ok)
            expect(sample3.reload.sample_details).to eq(legacy_details.merge('reference_component_changed' => false))
            expect(sample3["#{amount_type}_amount_value"]).to eq(quantities[:value])
            expect(sample3["#{amount_type}_amount_unit"]).to eq(quantities[:unit])
            expect(sample3.amount_g(amount_type)).to eq(quantities[:mass])
            expect(sample3.components.ids).to eq(component_ids)

            get "/api/v1/reactions/#{reaction1.id}"

            expect(response).to have_http_status(:ok)
            product = parsed_json_response.dig('reaction', 'products').find { |entry| entry['id'] == sample3.id }
            expect(product).to include(
              "#{amount_type}_amount_value" => quantities[:value],
              "#{amount_type}_amount_unit" => quantities[:unit],
              'sample_details' => legacy_details.merge('reference_component_changed' => false),
            )
          end
        end
      end

      [nil, {}, { 'reference_component_changed' => true }].each do |details|
        it "keeps unresolved metadata when sample_details is #{details.inspect}" do
          material_payload['sample_details'] = details

          put "/api/v1/reactions/#{reaction1.id}", params: save_payload, as: :json

          expect(response).to have_http_status(:ok)
          expect(sample3.reload.sample_details).to eq(stored_details)
        end
      end

      it 'keeps unresolved metadata when sample_details is omitted' do
        material_payload.delete('sample_details')

        put "/api/v1/reactions/#{reaction1.id}", params: save_payload, as: :json

        expect(response).to have_http_status(:ok)
        expect(sample3.reload.sample_details).to eq(stored_details)
      end

      it 'does not settle metadata for an ordinary sample' do
        sample3.update!(sample_type: Sample::SAMPLE_TYPE_MICROMOLECULE)

        put "/api/v1/reactions/#{reaction1.id}", params: save_payload, as: :json

        expect(response).to have_http_status(:ok)
        expect(sample3.reload.sample_details).to eq(stored_details)
      end
    end

    context 'when an open mixture draft outlives its reaction row' do
      it 'unlinks the removed mixture without deleting its sample or analyses' do
        sample2.update!(sample_type: Sample::SAMPLE_TYPE_MIXTURE)
        container_id = sample2.container.id
        put "/api/v1/reactions/#{reaction1.id}", params: {
          container: reaction_container, preserve_removed_sample_ids: [sample2.id],
          materials: { starting_materials: [{ id: sample1.id, is_new: false, reference: true,
                                              target_amount_value: 1, target_amount_unit: 'g', equivalent: 1 }] }
        }, as: :json

        expect(response).to have_http_status(:ok)
        expect(Sample.find(sample2.id).container.id).to eq(container_id)
        expect(reaction1.reactions_samples.where(sample_id: sample2.id)).not_to exist
        expect(sample2.reload.update(name: 'Saved standalone draft')).to be(true)
      end

      it 'returns explicit temporary ids for newly persisted mixtures and their components' do
        stock = create(:sample, sample_type: Sample::SAMPLE_TYPE_MIXTURE, collections: [collection1])
        components = Array.new(2) do |index|
          { id: "new-component-#{index}", position: index, component_properties: {
            molecule_id: stock.molecule_id, reference: index.zero?, amount_mol: 0.01,
            relative_molecular_weight: 100
          } }
        end
        put "/api/v1/reactions/#{reaction1.id}", params: {
          container: reaction_container,
          materials: { reactants: [{ id: 'new-mixture', parent_id: stock.id, is_new: true,
                                     sample_type: Sample::SAMPLE_TYPE_MIXTURE, target_amount_value: 1,
                                     target_amount_unit: 'g', equivalent: 1, components: components }] },
        }, as: :json

        expect(response).to have_http_status(:ok)
        material = reaction1.reload.reactants.first
        mapping = parsed_json_response.dig('material_id_map', 'new-mixture')
        expect(mapping['id']).to eq(material.id)
        expect(mapping['component_ids'].values).to match_array(material.components.pluck(:id))
        expect(mapping['component_ids'].keys).to contain_exactly('new-component-0', 'new-component-1')
      end
    end

    context 'when updating and reassigning existing materials' do
      let(:params) do
        {
          'id' => reaction1.id,
          'name' => 'new name',
          'container' => reaction_container,
          'materials' => {
            'starting_materials' => [
              {
                'id' => sample1.id,
                'target_amount_unit' => 'mg',
                'target_amount_value' => 76.09596,
                'equivalent' => 1,
                'reference' => true,
                'is_new' => false,
              },
              {
                'id' => sample2.id,
                'target_amount_unit' => 'mg',
                'target_amount_value' => 99.08404,
                'equivalent' => 5.5,
                'reference' => false,
                'is_new' => false,
              },
            ],
            'products' => [
              {
                'id' => sample3.id,
                'target_amount_unit' => 'mg',
                'target_amount_value' => 99.08404,
                'equivalent' => 5.5,
                'reference' => false,
                'is_new' => false,
              },
            ],
          },
        }
      end
      let(:r) { Reaction.find(reaction1.id) }

      before do
        put "/api/v1/reactions/#{reaction1.id}", params: params, as: :json
      end

      it 'updates the reaction attributes' do
        expect(r.name).to eq('new name')
      end

      it 'updates the sample attributes' do
        s1 = r.starting_materials.find(sample1.id)
        s2 = r.starting_materials.find(sample2.id)
        expect(s1.attributes).to include(
          'target_amount_unit' => 'mg', 'target_amount_value' => 76.09596,
        )
        expect(s2.attributes).to include(
          'target_amount_unit' => 'mg', 'target_amount_value' => 99.08404,
        )
      end

      it 'materials associations and reassign to a new group' do
        sa1 = r.reactions_starting_material_samples
               .find_by(sample_id: sample1.id)
        sa2 = r.reactions_starting_material_samples
               .find_by(sample_id: sample2.id)
        sa2_eq = (sa2.sample.amount_mmol / sa1.sample.amount_mmol).round(14)
        expect(sa1.attributes).to include(
          'reference' => true, 'equivalent' => 1.0,
        )
        expect(sa2.attributes).to include('reference' => false)
        expect(sa2.equivalent.round(14)).to eq(sa2_eq)
        expect(r.reactions_reactant_samples).to be_empty
      end

      it 'deletes only not included samples' do
        expect(
          r.reactions_product_samples.find_by(sample_id: sample3.id),
        ).to be_present
        expect(
          r.reactions_product_samples.find_by(sample_id: sample4.id),
        ).not_to be_present
      end
    end

    context 'when removing a material that is referenced by the variations' do
      let(:params) do
        {
          'id' => reaction1.id,
          'container' => reaction_container,
          'materials' => {
            'starting_materials' => [{ 'id' => sample1.id, 'reference' => true, 'equivalent' => 1, 'is_new' => false }],
            'reactants' => [{ 'id' => sample2.id, 'equivalent' => 2, 'is_new' => false }],
            'products' => [{ 'id' => sample3.id, 'equivalent' => 1, 'is_new' => false }],
          },
          'variations' => [{
            'id' => 1,
            'uuid' => SecureRandom.uuid,
            'startingMaterials' => { sample1.id.to_s => variation_entry(1) },
            'reactants' => { sample2.id.to_s => variation_entry(2) },
            'products' => { sample3.id.to_s => variation_entry(3), sample4.id.to_s => variation_entry(4) },
            'solvents' => {},
          }],
        }
      end

      before do
        put "/api/v1/reactions/#{reaction1.id}", params: params, as: :json
      end

      it 'drops the removed material from the variations' do
        variation = Reaction.find(reaction1.id).variations.first
        expect(variation['startingMaterials']).to eq(sample1.id.to_s => variation_entry(1))
        expect(variation['reactants']).to eq(sample2.id.to_s => variation_entry(2))
        expect(variation['products']).to eq(sample3.id.to_s => variation_entry(3))
      end

      it 'returns the updated variations' do
        products = JSON.parse(response.body)['reaction']['variations'].first['products']
        expect(products.keys).to eq([sample3.id.to_s])
      end
    end

    context 'when moving a material to another group and adding its column there in the same save' do
      let(:params) do
        {
          'id' => reaction1.id,
          'container' => reaction_container,
          'materials' => {
            'starting_materials' => [
              { 'id' => sample1.id, 'reference' => true, 'equivalent' => 1, 'is_new' => false },
              { 'id' => sample2.id, 'equivalent' => 2, 'is_new' => false },
            ],
            'reactants' => [],
            'products' => [
              { 'id' => sample3.id, 'equivalent' => 1, 'is_new' => false },
              { 'id' => sample4.id, 'equivalent' => 1, 'is_new' => false },
            ],
          },
          'variations' => [{
            'id' => 1,
            'uuid' => SecureRandom.uuid,
            'startingMaterials' => { sample1.id.to_s => variation_entry(1), sample2.id.to_s => variation_entry(5) },
            'reactants' => { sample2.id.to_s => variation_entry(2) },
            'products' => { sample3.id.to_s => variation_entry(3), sample4.id.to_s => variation_entry(4) },
            'solvents' => {},
          }],
        }
      end

      before do
        put "/api/v1/reactions/#{reaction1.id}", params: params, as: :json
      end

      it 'keeps the new column and drops the old group key' do
        variation = Reaction.find(reaction1.id).variations.first
        expect(variation['startingMaterials']).to eq(
          sample1.id.to_s => variation_entry(1), sample2.id.to_s => variation_entry(5),
        )
        expect(variation['reactants']).to eq({})
      end
    end

    context 'when updating volume through the legacy compatibility field' do
      let(:legacy_value) { true }
      let(:params) do
        {
          'id' => reaction1.id,
          'name' => 'test reaction',
          'volume' => 0.5,
          'use_reaction_volume' => legacy_value,
          'container' => reaction_container,
          'materials' => {
            'starting_materials' => [
              {
                'id' => sample1.id,
                'target_amount_unit' => 'mg',
                'target_amount_value' => 76.09596,
                'equivalent' => 1,
                'reference' => true,
                'is_new' => false,
              },
            ],
          },
        }
      end
      let(:r) { Reaction.find(reaction1.id) }

      before do
        put "/api/v1/reactions/#{reaction1.id}", params: params, as: :json
      end

      it 'updates the volume attribute' do
        expect(r.volume).to eq(0.5)
      end

      it 'maps a true legacy value to reaction_volume' do
        expect(r.concentration_mode).to eq('reaction_volume')
      end

      it 'derives the true compatibility boolean from concentration_mode' do
        expect(r.use_reaction_volume).to be(true)
        expect(r[:use_reaction_volume]).to be(true)
      end

      it 'maps a false legacy value to solvents_only' do
        put "/api/v1/reactions/#{reaction1.id}",
            params: params.merge('use_reaction_volume' => false),
            as: :json
        r.reload

        expect(r.concentration_mode).to eq('solvents_only')
        expect(r.use_reaction_volume).to be(false)
        expect(r[:use_reaction_volume]).to be(false)
      end
    end

    context 'when creating new materials' do
      let(:params) do
        {
          'id' => reaction1.id,
          'name' => 'new name',
          'container' => new_root_container,
          'materials' => {
            'starting_materials' => [
              {
                'id' => sample1.id,
                'target_amount_unit' => 'mg',
                'target_amount_value' => 76.09596,
                'equivalent' => 1,
                'reference' => false,
                'is_new' => false,
              },
              {
                'id' => sample2.id,
                'amount_unit' => 'mg',
                'amount_value' => 99.08404,
                'equivalent' => 5.5,
                'reference' => false,
                'is_new' => false,
                'container' => new_root_container,
              },
            ],
            'products' => [
              'id' => 'd4ca4ec0-6d8e-11e5-b2f1-c9913eb3e335',
              'name' => 'New Subsample 1',
              'target_amount_unit' => 'mg',
              'target_amount_value' => 76.09596,
              'parent_id' => sample1.id,
              'reference' => true,
              'equivalent' => 1,
              'is_new' => true,
              'is_split' => true,
              'molfile' => build(:molfile, type: 'test_2'),
              'container' => new_root_container,
            ],
          },
        }
      end
      let(:r) { Reaction.find(reaction1.id) }

      before do
        put("/api/v1/reactions/#{reaction1.id}.json",
            params: params.to_json,
            headers: { 'CONTENT_TYPE' => 'application/json' })
      end

      it 'creates subsamples' do
        subsample = r.products.last
        expect(subsample.parent).to eq(sample1)
        expect(subsample.attributes).to include(
          'target_amount_value' => 76.09596,
          'target_amount_unit' => 'mg',
        )
        subsample_association = r.reactions_product_samples
                                 .find_by(sample_id: subsample.id)
        expect(subsample_association.attributes).to include(
          'reference' => true, 'equivalent' => 1,
        )
      end
    end
  end

  describe 'POST /api/v1/reactions' do
    let(:collection1) { create(:collection, label: 'Collection #1', user: user) }
    let(:sample1) { create(:sample, name: 'Sample 1', container: create(:container), collections: [collection1]) }
    let(:molfile1) { sample1.molecule.molfile }

    context 'when adding reaction to collection' do
      let(:params) do
        {
          'collection_id' => collection1.id,
          'container' => new_root_container,
          'literatures' => {
            'foo' => { 'title' => 'Foo', 'url' => 'foo.com' },
          },
          'origin' => { 'short_label' => 'bar' },
          'materials' => {
            'products' => [{
              'id' => 'd4ca4ec0-6d8e-11e5-b2f1-c9913eb3e335',
              'name' => 'New Subsample 1',
              'target_amount_unit' => 'mg',
              'target_amount_value' => 76.09596,
              'parent_id' => sample1.id,
              'reference' => true,
              'equivalent' => 1,
              'is_new' => true,
              'is_split' => true,
              'molfile' => build(:molfile, type: 'test_2'),
              'molecule' => { molfile: molfile1 },
              'container' => new_root_container,
            }],
          },
        }
      end

      it 'links reaction to collection' do
        expect do
          post('/api/v1/reactions.json', params: params.to_json, headers: { 'CONTENT_TYPE' => 'application/json' })
        end.to change(CollectionsReaction, :count).by(2)

        reaction_id = JSON.parse(response.body)['reaction']['id']
        match = CollectionsReaction.where(collection_id: collection1.id, reaction_id: reaction_id).first
        expect(match).not_to be_nil
      end

      it 'persists product mixture components and returns ID mappings on create' do
        payload = params.deep_dup
        payload['materials']['products'].first.merge!(
          'sample_type' => Sample::SAMPLE_TYPE_MIXTURE,
          'real_amount_value' => 10,
          'real_amount_unit' => 'g',
          'sample_details' => { 'total_mixture_mass_g' => 10, 'reference_relative_molecular_weight' => 2789.5 },
          'components' => [0.3017, 9.6983].map.with_index do |mass, index|
            {
              'id' => "temporary-component-#{index}",
              'position' => index,
              'component_properties' => {
                'molecule_id' => sample1.molecule_id,
                'material_group' => 'solid',
                'amount_g' => mass,
                'amount_mol' => mass / sample1.molecule.molecular_weight,
                'reference' => index.zero?,
                'purity' => 1,
              },
            }
          end,
        )

        post '/api/v1/reactions', params: payload, as: :json

        expect(response).to have_http_status(:created)
        reaction = Reaction.find(parsed_json_response.dig('reaction', 'id'))
        product = reaction.products.first
        expect(product.components.count).to eq(2)
        expect(product.components.order(:position).map { |component| component.component_properties['amount_g'] })
          .to eq([0.3017, 9.6983])
        client_id = payload['materials']['products'].first.fetch('id')
        mapping = parsed_json_response.fetch('material_id_map').fetch(client_id)
        expect(mapping).to eq(
          'id' => product.id,
          'component_ids' => {
            'temporary-component-0' => product.components.find_by!(position: 0).id,
            'temporary-component-1' => product.components.find_by!(position: 1).id,
          },
        )
        get "/api/v1/components/#{product.id}"
        expect(response).to have_http_status(:ok)
        expect(parsed_json_response.size).to eq(2)
      end

      it 'returns an empty material map when no materials are created' do
        post '/api/v1/reactions', params: {
          collection_id: collection1.id, container: new_root_container, materials: {}
        }, as: :json

        expect(response).to have_http_status(:created)
        expect(parsed_json_response.fetch('material_id_map')).to eq({})
        expect(parsed_json_response.dig('reaction', 'id')).to be_an(Integer)
      end
    end

    context 'when creating new materials' do
      let(:params) do
        {
          'name' => 'r001',
          'collection_id' => collection1.id,
          'container' => new_root_container,
          'materials' => {
            'products' => [{
              'id' => 'd4ca4ec0-6d8e-11e5-b2f1-c9913eb3e335',
              'name' => 'New Subsample 1',
              'target_amount_unit' => 'mg',
              'target_amount_value' => 76.09596,
              'parent_id' => sample1.id,
              'reference' => true,
              'equivalent' => 1,
              'is_new' => true,
              'is_split' => true,
              'molfile' => build(:molfile, type: 'test_2'),
              'molecule' => { molfile: molfile1 },
              'container' => new_root_container,
            }],
            'reactants' => [{
              'id' => 'd4ca4ec0-6d8e-11e5-b2f1-c9913eb3e336',
              'name' => 'Copied Sample',
              'solvent' => [{ label: 'Acetone', smiles: 'CC(C)=O', ratio: '100' }],
              'target_amount_unit' => 'mg',
              'target_amount_value' => 86.09596,
              'reference' => false,
              'equivalent' => 2,
              'is_new' => true,
              'is_split' => false,
              'molfile' => molfile1,
              'container' => new_root_container,
            }],
          },
        }
      end
      let(:r) { Reaction.find_by(name: 'r001') }

      before do
        post('/api/v1/reactions.json',
             params: params.to_json,
             headers: { 'CONTENT_TYPE' => 'application/json' })
      end

      it 'creates subsamples' do
        subsample = r.products.last

        expect(subsample.parent).to eq(sample1)
        expect(subsample.attributes).to include(
          'target_amount_value' => 76.09596,
          'target_amount_unit' => 'mg',
        )

        subsample_association = r.reactions_product_samples
                                 .find_by(sample_id: subsample.id)
        expect(subsample_association.attributes).to include(
          'reference' => true, 'equivalent' => 1,
        )
      end

      it 'creates a copied sample' do
        reactant = r.reactants.last
        expect(reactant.attributes).to include(
          'name' => 'Copied Sample',
          'target_amount_value' => 86.09596,
          'target_amount_unit' => 'mg',
          'solvent' => [{ 'label' => 'Acetone', 'smiles' => 'CC(C)=O', 'ratio' => '100' }],
        )
        reactant_association = r.reactions_reactant_samples
                                .find_by(sample_id: reactant.id)
        expect(reactant_association.attributes).to include(
          'reference' => false, 'equivalent' => 2,
        )
      end
    end

    context 'when creating reaction with volume and concentration mode' do
      let(:params) do
        {
          'name' => 'r002',
          'collection_id' => collection1.id,
          'volume' => 0.75,
          'use_reaction_volume' => true,
          'concentration_mode' => 'combined',
          'container' => new_root_container,
          'materials' => {
            'products' => [{
              'id' => 'd4ca4ec0-6d8e-11e5-b2f1-c9913eb3e335',
              'name' => 'New Subsample 1',
              'target_amount_unit' => 'mg',
              'target_amount_value' => 76.09596,
              'parent_id' => sample1.id,
              'reference' => true,
              'equivalent' => 1,
              'is_new' => true,
              'is_split' => true,
              'molfile' => build(:molfile, type: 'test_2'),
              'molecule' => { molfile: molfile1 },
              'container' => new_root_container,
            }],
          },
        }
      end
      let(:r) { Reaction.find_by(name: 'r002') }

      before do
        post('/api/v1/reactions.json',
             params: params.to_json,
             headers: { 'CONTENT_TYPE' => 'application/json' })
      end

      it 'creates reaction with volume attribute' do
        expect(r.volume).to eq(0.75)
      end

      it 'creates reaction with concentration_mode attribute' do
        expect(r.concentration_mode).to eq('combined')
      end

      it 'keeps concentration_mode authoritative over the legacy boolean' do
        expect(r.use_reaction_volume).to be(false)
        expect(r[:use_reaction_volume]).to be(false)
      end
    end

    context 'when creating a copied reaction' do
      let!(:new_container) do
        {
          'name' => 'new',
          'attachments' => [],
          'is_deleted' => false,
          'is_new' => false,
          'containable_type' => 'Reaction',
          'containable_id' => 1,
          'description' => '',
          'container_type' => 'root',
          'extended_metadata' => {},
          'children' => [],
        }
      end
      let(:r) { Reaction.last }

      let(:params) do
        {
          'name' => ' Copy',
          'collection_id' => collection1.id,
          'container' => new_container,
          'materials' => {
            'products' => [{
              'id' => 'd4ca4ec0-6d8e-11e5-b2f1-c9913eb3e335',
              'name' => 'JHX-1-A',
              'target_amount_unit' => 'mg',
              'target_amount_value' => 76.09596,
              'reference' => true,
              'equivalent' => 1,
              'is_new' => true,
              'is_split' => true,
              # 'molecule' => { molfile: molfile1 },
              'molfile' => molfile1,
              'container' => new_container,
            }],
          },
        }
      end

      before do
        post '/api/v1/reactions', params: params, as: :json
      end

      it 'create products with name realted to the reaction short_label' do
        product = r.products.first
        expect(product.name).to include(r.short_label)
      end
    end

    context 'when copying a reaction with variations' do
      let(:product_uuid) { 'd4ca4ec0-6d8e-11e5-b2f1-c9913eb3e335' }
      let(:removed_sample) { create(:sample, name: 'Removed', collections: [collection1]) }
      let(:source_reaction) { create(:reaction, name: 'source', collections: [collection1]) }
      let(:copied_product) do
        {
          'id' => product_uuid,
          'name' => 'Copied product',
          'target_amount_unit' => 'mg',
          'target_amount_value' => 76.09596,
          'reference' => true,
          'equivalent' => 1,
          'is_new' => true,
          'is_split' => false,
          'molfile' => molfile1,
          'molecule_id' => sample1.molecule_id,
          'container' => new_root_container,
        }
      end
      let(:variation_products) { { product_uuid => variation_entry(2) } }
      let(:params) do
        {
          'name' => 'r003',
          'collection_id' => collection1.id,
          'container' => new_root_container,
          'origin' => { 'id' => source_reaction.id, 'short_label' => source_reaction.short_label },
          'materials' => { 'products' => [copied_product] },
          'variations' => [{
            'id' => 1,
            'uuid' => SecureRandom.uuid,
            'startingMaterials' => { removed_sample.id.to_s => variation_entry(1) },
            'reactants' => {},
            'products' => variation_products,
            'solvents' => {},
          }],
        }
      end
      let(:r) { Reaction.find_by(name: 'r003') }

      before do
        ReactionsProductSample.create!(reaction: source_reaction, sample: sample1, position: 0)
        removed_sample.destroy
      end

      def create_copy
        post('/api/v1/reactions.json', params: params.to_json, headers: { 'CONTENT_TYPE' => 'application/json' })
      end

      it 'maps the preliminary material ids to the saved samples and drops the removed one' do
        create_copy

        expect(response).to have_http_status(:created)
        variation = r.variations.first
        expect(variation['startingMaterials']).to eq({})
        expect(variation['products']).to eq(r.products.first.id.to_s => variation_entry(2))
      end

      it "maps the source reaction's sample ids (older clients) to the copied samples by position" do
        params['variations'].first['products'] = { sample1.id.to_s => variation_entry(2) }

        create_copy

        expect(r.variations.first['products']).to eq(r.products.first.id.to_s => variation_entry(2))
      end

      it 'does not use an origin reaction the user cannot read' do
        unreadable = create(:reaction, name: 'unreadable', collections: [create(:collection, user: other_user)])
        unreadable_product = create(:sample, name: 'unreadable product', collections: unreadable.collections)
        ReactionsProductSample.create!(reaction: unreadable, sample: unreadable_product, position: 0)
        params['origin'] = { 'id' => unreadable.id, 'short_label' => unreadable.short_label }
        params['variations'].first['products'] = { unreadable_product.id.to_s => variation_entry(2) }

        create_copy

        expect(r.variations.first['products']).to eq({})
      end

      it 'leaves no reaction behind when a step of the create fails' do
        allow_any_instance_of(Usecases::Reactions::UpdateMaterials).to receive(:execute!) # rubocop:disable RSpec/AnyInstance
          .and_raise(ActiveRecord::RecordInvalid)

        expect { create_copy }.to raise_error(ActiveRecord::RecordInvalid)
        expect(Reaction.with_deleted.where(name: 'r003')).to be_empty
      end
    end

    context 'when collection_id points to a read-only shared collection' do
      let(:read_only_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:read_elements])
        end
      end
      let(:params) do
        {
          collection_id: read_only_collection.id,
          container: new_root_container,
          materials: { products: [] },
        }
      end

      before { post '/api/v1/reactions', params: params.to_json, headers: { 'CONTENT_TYPE' => 'application/json' } }

      it 'returns 403 forbidden' do
        expect(response).to have_http_status :forbidden
      end

      it 'does not create the reaction' do
        expect(Reaction.count).to eq 0
      end
    end

    context 'when collection_id points to a writable shared collection' do
      let(:writable_collection) do
        create(:collection, user: other_user).tap do |c|
          create(:collection_share, collection: c, shared_with: user,
                                    permission_level: CollectionShare::PERMISSION_LEVELS[:add_elements])
        end
      end
      let(:params) do
        {
          name: 'shared_write_reaction',
          collection_id: writable_collection.id,
          container: new_root_container,
          materials: { products: [] },
        }
      end

      before { post '/api/v1/reactions', params: params.to_json, headers: { 'CONTENT_TYPE' => 'application/json' } }

      it 'returns 201 created' do
        expect(response).to have_http_status :created
      end

      it 'creates the reaction in the shared collection' do
        reaction = Reaction.find_by(name: 'shared_write_reaction')
        expect(reaction).not_to be_nil
        expect(reaction.collections).to include(writable_collection)
      end
    end
  end
end
# rubocop:enable RSpec/IndexedLet, RSpec/MultipleExpectations, RSpec/MultipleMemoizedHelpers
