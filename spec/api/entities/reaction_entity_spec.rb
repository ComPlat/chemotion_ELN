# frozen_string_literal: true

require 'rails_helper'

describe Entities::ReactionEntity do
  describe '.represent' do
    subject(:entity) do
      described_class.represent(
        reaction,
        detail_levels: detail_levels,
        displayed_in_list: displayed_in_list,
        policy: policy,
      )
    end

    let(:detail_levels) { { Reaction => detail_level } }
    let(:displayed_in_list) { false }
    let(:policy) { nil }
    let(:reaction) do
      create(
        :reaction_with_variations,
        reactants: [create(:valid_sample)],
        products: [create(:valid_sample)],
        starting_materials: [create(:valid_sample)],
        solvents: [create(:valid_sample)],
        purification_solvents: [create(:valid_sample)],
      )
    end

    context 'when detail level for Reaction is 10' do
      let(:detail_level) { 10 }

      it 'returns a reaction with following attributes' do
        expect(grape_entity_as_hash).to include(
          can_copy: false,
          can_update: false,
          description: reaction.description,
          id: reaction.id,
          is_restricted: false,
          observation: reaction.observation,
          role: reaction.role,
          type: 'reaction',
          conditions: reaction.conditions,
          dangerous_products: reaction.dangerous_products,
          duration: reaction.duration,
          environment: reaction.environment,
          name: reaction.name,
          origin: reaction.origin,
          purification: reaction.purification,
          reaction_svg_file: reaction.reaction_svg_file,
          rf_value: reaction.rf_value,
          rinchi_long_key: reaction.rinchi_long_key,
          rinchi_short_key: reaction.rinchi_short_key,
          rinchi_web_key: reaction.rinchi_web_key,
          rxno: reaction.rxno,
          short_label: reaction.short_label,
          solvent: reaction.solvent,
          status: reaction.status,
          temperature: reaction.temperature,
          timestamp_start: reaction.timestamp_start,
          timestamp_stop: reaction.timestamp_stop,
          tlc_description: reaction.tlc_description,
          tlc_solvents: reaction.tlc_solvents,
          vessel_size: reaction.vessel_size,
          gaseous: reaction.gaseous,
          volume: reaction.volume,
          use_reaction_volume: reaction.use_reaction_volume,
          concentration_mode: reaction.concentration_mode,
          user_labels: [],
          weight_percentage: reaction.weight_percentage,
        )
      end

      it 'returns a reaction with variations' do
        expect(grape_entity_as_hash[:variations]).to match_array(reaction.variations.map(&:deep_symbolize_keys))
      end

      # The diff follows the reaction and sample models rather than a fixed list of keys, so it has
      # to survive being represented untouched - anything dropped here would be a change the user
      # made and then lost on the next reload.
      it 'returns the diff of a variation unfiltered' do
        reaction.variations[0]['data']['some_new_reaction_attribute'] = 'kept'

        expect(grape_entity_as_hash[:variations][0][:data]).to include(some_new_reaction_attribute: 'kept')
      end

      it 'omits legacy_data from variations that do not carry any' do
        expect(grape_entity_as_hash[:variations][0]).not_to include(:legacy_data)
      end

      it 'returns legacy_data of a converted variation, so that saving cannot drop it' do
        reaction.variations[0]['legacy_data'] = { 'properties' => { 'duration' => { 'value' => '42' } } }

        expect(grape_entity_as_hash[:variations][0][:legacy_data]).to eq(
          { properties: { duration: { value: '42' } } },
        )
      end

      it 'returns a reaction with products' do
        expect(grape_entity_as_hash[:products]).not_to be_empty
      end

      it 'returns a reaction with purification_solvents' do
        expect(grape_entity_as_hash[:purification_solvents]).not_to be_empty
      end

      it 'returns a reaction with reactants' do
        expect(grape_entity_as_hash[:reactants]).not_to be_empty
      end

      it 'returns a reaction with solvents' do
        expect(grape_entity_as_hash[:solvents]).not_to be_empty
      end

      it 'returns a reaction with starting_materials' do
        expect(grape_entity_as_hash[:starting_materials]).not_to be_empty
      end

      it 'returns a reaction with code_log' do
        expect(grape_entity_as_hash[:code_log]).not_to be_empty
      end

      it 'returns a reaction with a container' do
        expect(grape_entity_as_hash[:container]).not_to be_empty
      end

      it 'returns a research_plan with segments' do
        pending 'Segments are an empty array because a segments factory is missing'
        raise 'missing segments factory'
        # expect(grape_entity_as_hash[:segments]).not_to be_empty
      end

      it 'returns a reaction with a tag' do
        expect(grape_entity_as_hash[:tag]).not_to be_empty
      end
    end

    context 'when detail level for Reaction is 0' do
      let(:detail_level) { 0 }

      it 'returns a reaction with following attributes' do
        expect(grape_entity_as_hash).to include(
          can_copy: false,
          can_update: false,
          description: reaction.description,
          id: reaction.id,
          is_restricted: true,
          observation: reaction.observation,
          role: reaction.role,
          type: 'reaction',
          conditions: '***',
          dangerous_products: [],
          duration: '***',
          environment: Reaction.column_defaults['environment'],
          name: '***',
          origin: nil,
          purification: [],
          reaction_svg_file: '***',
          rf_value: '***',
          rinchi_long_key: '***',
          rinchi_short_key: '***',
          rinchi_web_key: '***',
          rxno: '***',
          short_label: '***',
          solvent: '***',
          status: '***',
          temperature: { 'data' => [], 'userText' => '', 'valueUnit' => '°C' },
          timestamp_start: '***',
          timestamp_stop: '***',
          tlc_description: '***',
          tlc_solvents: '***',
          variations: [],
          vessel_size: { 'unit' => 'ml', 'amount' => nil },
          gaseous: false,
          volume: '***',
          use_reaction_volume: false,
          concentration_mode: 'solvents_only',
          weight_percentage: false,
        )
      end

      it 'returns a reaction with products' do
        expect(grape_entity_as_hash[:products]).not_to be_empty
      end

      it 'returns a reaction with purification_solvents' do
        expect(grape_entity_as_hash[:purification_solvents]).not_to be_empty
      end

      it 'returns a reaction with reactants' do
        expect(grape_entity_as_hash[:reactants]).not_to be_empty
      end

      it 'returns a reaction with solvents' do
        expect(grape_entity_as_hash[:solvents]).not_to be_empty
      end

      it 'returns a reaction with starting_materials' do
        expect(grape_entity_as_hash[:starting_materials]).not_to be_empty
      end

      it 'returns a reaction without code_log' do
        expect(grape_entity_as_hash[:code_log]).to eq(nil)
      end

      it 'returns a reaction without a container' do
        expect(grape_entity_as_hash[:container]).to eq(nil)
      end

      it 'returns a research_plan without segments' do
        expect(grape_entity_as_hash[:segments]).to be_empty
      end

      it 'returns a reaction without a tag' do
        expect(grape_entity_as_hash[:tag]).to eq(nil)
      end
    end

    context 'when entity represented with a policy' do
      let(:detail_level) { 10 }
      let(:policy) do
        Struct.new(:update?, :copy?).new(true, true)
      end

      it 'returns the policy releated attributes' do
        expect(grape_entity_as_hash).to include(
          can_copy: true,
          can_update: true,
        )
      end
    end

    context 'when entity is displayed in list' do
      let(:displayed_in_list) { true }
      let(:detail_level) { 10 }

      it 'returns a sample without following attributes' do
        expect(grape_entity_as_hash).not_to include(
          :can_copy,
          :can_update,
          :description,
          :observation,
          :conditions,
          :dangerous_products,
          :duration,
          :environment,
          :purification,
          :rf_value,
          :solvent,
          :temperature,
          :timestamp_start,
          :timestamp_stop,
          :tlc_description,
          :tlc_solvents,
        )
      end

      it 'returns a reaction without code_log' do
        expect(grape_entity_as_hash[:code_log]).to eq(nil)
      end

      it 'returns a reaction without container' do
        expect(grape_entity_as_hash[:container]).to eq(nil)
      end

      it 'returns a reaction without products' do
        expect(grape_entity_as_hash[:products]).to be_empty
      end

      it 'returns a reaction without purification_solvents' do
        expect(grape_entity_as_hash[:purification_solvents]).to be_empty
      end

      it 'returns a reaction without reactants' do
        expect(grape_entity_as_hash[:reactants]).to be_empty
      end

      it 'returns a reaction without segments' do
        expect(grape_entity_as_hash[:segments]).to be_empty
      end

      it 'returns a reaction without solvents' do
        expect(grape_entity_as_hash[:solvents]).to be_empty
      end

      it 'returns a reaction without starting_materials' do
        expect(grape_entity_as_hash[:starting_materials]).to be_empty
      end
    end
  end
end
