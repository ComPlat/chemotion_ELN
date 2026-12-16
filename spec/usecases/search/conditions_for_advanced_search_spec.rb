# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::Search::ConditionsForAdvancedSearch do
  describe '#filter!' do
    context 'with a private note condition' do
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

    context 'with a segment field condition' do
      let(:segment_klass_id) { 42 }
      let(:filter) do
        {
          'link' => '', 'match' => 'ILIKE', 'table' => 'device_descriptions', 'value' => 'TEM',
          'field' => {
            'table' => 'segments', 'column' => 'mode', 'key' => 'general', 'type' => 'text',
            'element_id' => segment_klass_id
          }
        }
      end

      it 'joins only segments that are not soft-deleted' do
        detail_levels = { sample_detail_level: 10, reaction_detail_level: 10 }
        conditions = described_class.new(detail_levels: detail_levels, params: [filter]).filter!

        segments_join = conditions[:joins].find { |join| join.include?('INNER JOIN segments') }
        expect(segments_join).to include("segments_#{segment_klass_id}.deleted_at IS NULL")
      end
    end
  end
end
