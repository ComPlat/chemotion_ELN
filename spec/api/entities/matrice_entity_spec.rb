# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Entities::MatriceEntity do
  describe '.represent' do
    subject(:serialized) { described_class.represent(matrice, options).serializable_hash }

    let(:options) { {} }
    let(:included_user) { create(:person, first_name: 'Jane', last_name: 'Doe') }
    let(:excluded_user) { create(:person, first_name: 'John', last_name: 'Roe') }
    let(:matrice) do
      create(:matrice, :enabled, name: 'fastInput', label: 'Fast input',
                                 include_ids: [included_user.id], exclude_ids: [excluded_user.id],
                                 configs: { 'cas_api_key' => 'very-secret-value' })
    end

    it 'exposes the feature flag fields' do
      expect(serialized.keys).to contain_exactly(:id, :enabled, :name, :label, :created_at, :updated_at,
                                                 :include_ids, :include_users, :exclude_ids, :exclude_users)
      expect(serialized).to include(id: matrice.id, enabled: true, name: 'fastInput', label: 'Fast input')
    end

    it 'does not expose the configs' do
      expect(serialized).not_to have_key(:configs)
      expect(serialized.to_json).not_to include('very-secret-value')
    end

    it 'lists the included and excluded users for the select boxes' do
      expect(serialized[:include_users]).to eq(
        [{ value: included_user.id, name: 'Jane Doe', label: "Jane Doe (#{included_user.name_abbreviation})" }],
      )
      expect(serialized[:exclude_users]).to eq(
        [{ value: excluded_user.id, name: 'John Roe', label: "John Roe (#{excluded_user.name_abbreviation})" }],
      )
    end

    context 'with the unexpose options' do
      let(:options) { { unexpose_include_ids: true, unexpose_exclude_ids: true } }

      it 'leaves out the user lists' do
        expect(serialized.keys).not_to include(:include_ids, :include_users, :exclude_ids, :exclude_users)
      end
    end
  end
end
