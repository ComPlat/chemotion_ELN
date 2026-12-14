# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::Reference do
  subject(:finder) { described_class.new }

  let(:user) { create(:person) }
  let(:literature) { create(:literature) }
  let(:sample) { create(:sample) }
  let(:reaction) { create(:reaction) }
  let(:sample_key) { "sample:#{sample.id}->literature:#{literature.id}:reference" }
  let(:reaction_key) { "reaction:#{reaction.id}->literature:#{literature.id}:reference" }

  def raw_literal(element_type, element_id)
    Literal.new(user: user, literature: literature, element_type: element_type, element_id: element_id,
                category: 'detail').save!(validate: false)
  end

  before do
    create(:literal, user: user, literature: literature, element: sample)
    create(:literal, user: user, literature: literature, element: reaction)
  end

  it 'finds the literature from a sample' do
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([sample_key])
  end

  it 'finds all referencing elements from a literature' do
    expect(finder.call('literature' => [literature.id]).map(&:key)).to contain_exactly(sample_key, reaction_key)
  end

  it 'ignores a soft-deleted literature' do
    literature.destroy
    expect(finder.call('sample' => [sample.id], 'literature' => [literature.id])).to eq([])
  end

  it 'collapses duplicate categories' do
    create(:literal, user: user, literature: literature, element: sample, category: 'refs')
    expect(finder.call('sample' => [sample.id]).map(&:key)).to eq([sample_key])
  end

  it 'maps other element types' do
    plan = create(:research_plan)
    create(:literal, user: user, literature: literature, element: plan)
    expect(finder.call('research_plan' => [plan.id]).map(&:key))
      .to eq(["research_plan:#{plan.id}->literature:#{literature.id}:reference"])
  end

  it 'maps generic elements' do
    raw_literal('Labimotion::Element', 99)
    expect(finder.call('literature' => [literature.id]).map(&:key))
      .to include("element:99->literature:#{literature.id}:reference")
  end

  it 'skips unknown element types' do
    raw_literal('Unknown', 5)
    expect(finder.call('literature' => [literature.id]).map(&:key)).to contain_exactly(sample_key, reaction_key)
  end

  context 'with cell lines' do
    let(:cell_line) { create(:cellline_sample) }
    let(:other) { create(:cellline_sample, cellline_material: cell_line.cellline_material) }
    let(:key) { "cell_line:#{cell_line.id}->literature:#{literature.id}:reference" }

    before do
      other
      raw_literal('CelllineMaterial', cell_line.cellline_material_id)
    end

    it 'finds the literature through the cell line material' do
      expect(finder.call('cell_line' => [cell_line.id]).map(&:key)).to include(key)
    end

    it 'finds every cell line sample of the material from the literature' do
      keys = finder.call('literature' => [literature.id]).map(&:key)
      expect(keys).to include(key, "cell_line:#{other.id}->literature:#{literature.id}:reference")
    end
  end

  it 'returns nothing for an empty frontier' do
    expect(count_queries { expect(finder.call({})).to eq([]) }).to eq(0)
  end

  it 'uses 1 query' do
    expect(count_queries { finder.call('sample' => [sample.id], 'literature' => [literature.id]) }).to eq(1)
  end
end
