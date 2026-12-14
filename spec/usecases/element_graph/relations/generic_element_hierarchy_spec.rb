# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::GenericElementHierarchy do
  subject(:finder) { described_class.new }

  let(:klass) { create(:element_klass) }
  let(:parent) { create(:element, element_klass: klass) }
  let(:child) { create(:element, element_klass: klass) }

  def keys(edges)
    edges.map(&:key)
  end

  describe 'explicit links' do
    let(:key) { "element:#{parent.id}->element:#{child.id}:generic_child" }

    before { Labimotion::ElementsElement.create!(parent_id: parent.id, element_id: child.id) }

    it 'finds the child from the parent' do
      expect(keys(finder.call('element' => [parent.id]))).to eq([key])
    end

    it 'finds the parent from the child' do
      expect(keys(finder.call('element' => [child.id]))).to eq([key])
    end

    it 'does not duplicate the edge when both ends are in the frontier' do
      expect(keys(finder.call('element' => [parent.id, child.id]))).to eq([key])
    end

    it 'ignores soft-deleted links' do
      Labimotion::ElementsElement.find_by(parent_id: parent.id).destroy
      expect(finder.call('element' => [parent.id])).to eq([])
    end
  end

  describe 'split copies' do
    let(:split_child) { create(:element, element_klass: klass, parent: parent) }
    let(:grandchild) { create(:element, element_klass: klass, parent: split_child) }

    before { grandchild }

    it 'finds the split child from the parent' do
      expect(keys(finder.call('element' => [parent.id])))
        .to eq(["element:#{parent.id}->element:#{split_child.id}:split"])
    end

    it 'finds the parent from the split child, and the grandchild only at the next level' do
      expect(keys(finder.call('element' => [split_child.id]))).to contain_exactly(
        "element:#{parent.id}->element:#{split_child.id}:split",
        "element:#{split_child.id}->element:#{grandchild.id}:split",
      )
    end

    it 'ignores soft-deleted children' do
      grandchild.destroy
      expect(keys(finder.call('element' => [split_child.id])))
        .to eq(["element:#{parent.id}->element:#{split_child.id}:split"])
    end
  end

  it 'returns nothing for an empty frontier' do
    expect(finder.call({})).to eq([])
    expect(finder.call('sample' => [1])).to eq([])
  end

  it 'uses 3 queries' do
    parent
    expect(count_queries { finder.call('element' => [parent.id]) }).to eq(3)
  end
end
