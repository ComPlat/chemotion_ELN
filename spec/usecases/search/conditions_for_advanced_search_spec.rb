# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::Search::ConditionsForAdvancedSearch do
  describe 'Search all' do
    def search(table, columns, match, value, element_id: 0)
      field = { 'column' => 'search_all', 'fields' => columns.map { |column| { 'column' => column } } }
      row = { 'table' => table, 'field' => field, 'match' => match, 'value' => value, 'element_id' => element_id }
      conditions = described_class.new(params: [row]).filter!
      conditions[:model_name].joins(conditions[:joins].join(' ')).where(conditions[:query])
    end

    it 'restricts negated results to the selected element class' do
      klass = create(:element_klass, name: 'mixture')
      other = create(:element_klass, name: 'solution')
      expected = create(:element, element_klass: klass, name: 'Hay')
      create(:element, element_klass: klass, name: 'Needle')
      create(:element, element_klass: other, name: 'Hay')

      results = search('elements', %w[name short_label], 'NOT ILIKE', 'needle', element_id: klass.id)
      expect(results).to contain_exactly(expected)
    end

    context 'with device tags' do
      let(:creator) { create(:person) }
      let!(:tagged) { create(:device_description, creator: creator, general_tags: %w[Other Microscope]) }
      let!(:untagged) { create(:device_description, creator: creator, general_tags: []) }

      it 'matches partial tags case-insensitively' do
        expect(search('device_descriptions', %w[name general_tags], 'ILIKE', 'micro')).to contain_exactly(tagged)
      end

      it 'negates the match across all tags' do
        expect(search('device_descriptions', %w[name general_tags], 'NOT ILIKE', 'micro')).to contain_exactly(untagged)
      end

      it 'requires a full tag for exact matches' do
        expect(search('device_descriptions', %w[name general_tags], '=', 'Micro')).to be_empty
      end
    end
  end

  describe '#filter!' do
    let(:sample) { create(:sample) }
    let(:params) do
      [
        { 'link' => '', 'match' => 'ILIKE', 'table' => 'samples', 'element_id' => 0,
          'field' => { 'column' => 'content', 'table' => 'samples' }, 'value' => 'sample note' },
      ]
    end

    before do
      create(:private_note, noteable: sample, user_id: sample.created_by, content: 'sample note')
    end

    it 'matches no private notes when no user is supplied' do
      conditions = described_class.new(params: params, detail_levels: { sample_detail_level: 10 }).filter!
      results = Sample.joins(conditions[:joins].join(' ')).where(conditions[:query])

      expect(results).to be_empty
    end
  end
end
