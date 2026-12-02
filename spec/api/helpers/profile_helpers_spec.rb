# frozen_string_literal: true

require 'rails_helper'

RSpec.describe ProfileHelpers do
  let(:helper) do
    Class.new do
      include ProfileHelpers
      attr_accessor :current_user
    end.new
  end
  let(:user) { create(:person) }
  let(:bao_value) { 'BAO:0000001 | bioassay' }

  before { helper.current_user = user }

  it 'stores BAO selections made through the shared analysis selector in BAO history' do
    helper.recent_ols_term_update('chmo', [bao_value])

    term = user.profile.reload.data.fetch('bao').first
    expect(term).to include('owl_name' => 'bao', 'term_id' => 'BAO:0000001', 'value' => " #{bao_value}")
    expect(user.profile.data.fetch('chmo').pluck('term_id')).not_to include('BAO:0000001')
  end

  it 'records dedicated BAO selections too' do
    helper.recent_ols_term_update('bao', [bao_value])
    expect(user.profile.reload.data.fetch('bao').first['term_id']).to eq('BAO:0000001')
  end

  it 'processes later terms even when an earlier term was already recently selected' do
    helper.recent_ols_term_update('chmo', [bao_value])
    helper.recent_ols_term_update('chmo', [bao_value, 'CHMO:0000001 | test method'])

    data = user.profile.reload.data
    expect(data.fetch('bao').size).to eq(1)
    expect(data.fetch('chmo').first['term_id']).to eq('CHMO:0000001')
  end

  it 'keeps the complete NCIT identifier in history' do
    helper.recent_ols_term_update('bao', ['NCIT:C18639 | Quantitative Autoradiography'])

    expect(user.profile.reload.data.fetch('bao').first['term_id']).to eq('NCIT:C18639')
  end

  it 'uses the selected source for an external term shared by both trees' do
    value = 'CHEBI:16646 | carbohydrate'
    helper.recent_ols_term_update('chmo', [value], ontology: 'bao')
    helper.recent_ols_term_update('chmo', [value], ontology: 'chmo')

    data = user.profile.reload.data
    expect(data.fetch('bao').first).to include('term_id' => 'CHEBI:16646', 'owl_name' => 'bao')
    expect(data.fetch('chmo').first).to include('term_id' => 'CHEBI:16646', 'owl_name' => 'chmo')
  end

  it 'honors an explicit CHMO source even for a BAO-prefixed identifier' do
    helper.recent_ols_term_update('chmo', [bao_value], ontology: 'chmo')

    expect(user.profile.reload.data.fetch('chmo').first['term_id']).to eq('BAO:0000001')
    expect(user.profile.data).not_to have_key('bao')
  end

  it 'falls back to legacy routing for an unrecognized source' do
    helper.recent_ols_term_update('chmo', [bao_value], ontology: 'layout')

    expect(user.profile.reload.data.fetch('bao').first['term_id']).to eq('BAO:0000001')
  end

  it 'keeps RXNO history working' do
    helper.recent_ols_term_update('rxno', ['RXNO:0000001 | test reaction'])

    expect(user.profile.reload.data.fetch('rxno').first).to include('owl_name' => 'rxno', 'term_id' => 'RXNO:0000001')
  end

  describe '#recent_analysis_ols_term_update' do
    it 'handles mixed sources and legacy analyses in the same container' do
      root = create(:root_container)
      [
        { 'kind' => 'NCIT:C18639 | Quantitative Autoradiography', 'kind_ontology' => 'bao' },
        { 'kind' => 'CHEBI:16646 | carbohydrate', 'kind_ontology' => 'chmo' },
        { 'kind' => bao_value },
      ].each do |metadata|
        create(:analysis_container, parent: root.children.first, extended_metadata: metadata)
      end

      helper.recent_analysis_ols_term_update(root)

      data = user.profile.reload.data
      expect(data.fetch('bao').pluck('term_id')).to contain_exactly('NCIT:C18639', 'BAO:0000001')
      expect(data.fetch('chmo').first['term_id']).to eq('CHEBI:16646')
    end

    it 'handles elements without a container' do
      expect { helper.recent_analysis_ols_term_update(nil) }.not_to raise_error
    end
  end
end
