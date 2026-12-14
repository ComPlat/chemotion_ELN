# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::PlanScreenWellplate do
  subject(:finder) { described_class.new }

  let(:plan) { create(:research_plan) }
  let(:screen) { create(:screen) }
  let(:wellplate) { create(:wellplate) }

  describe 'research plan -> wellplate' do
    let(:key) { "research_plan:#{plan.id}->wellplate:#{wellplate.id}:research_plan_wellplate" }

    before { ResearchPlansWellplate.create!(research_plan: plan, wellplate: wellplate) }

    it 'is found from both sides' do
      expect(finder.call('research_plan' => [plan.id]).map(&:key)).to eq([key])
      expect(finder.call('wellplate' => [wellplate.id]).map(&:key)).to eq([key])
    end

    it 'ignores a soft-deleted link' do
      ResearchPlansWellplate.find_by(research_plan_id: plan.id).destroy
      expect(finder.call('research_plan' => [plan.id], 'wellplate' => [wellplate.id])).to eq([])
    end
  end

  describe 'screen -> wellplate' do
    let(:key) { "screen:#{screen.id}->wellplate:#{wellplate.id}:screen_wellplate" }

    before { ScreensWellplate.create!(screen: screen, wellplate: wellplate) }

    it 'is found from both sides' do
      expect(finder.call('screen' => [screen.id]).map(&:key)).to eq([key])
      expect(finder.call('wellplate' => [wellplate.id]).map(&:key)).to eq([key])
    end

    it 'ignores a soft-deleted link' do
      ScreensWellplate.find_by(screen_id: screen.id).destroy
      expect(finder.call('screen' => [screen.id])).to eq([])
    end
  end

  describe 'research plan -> screen' do
    let(:key) { "research_plan:#{plan.id}->screen:#{screen.id}:research_plan_screen" }

    before { ResearchPlansScreen.create!(research_plan: plan, screen: screen) }

    it 'is found from both sides' do
      expect(finder.call('research_plan' => [plan.id]).map(&:key)).to eq([key])
      expect(finder.call('screen' => [screen.id]).map(&:key)).to eq([key])
    end

    it 'ignores a soft-deleted link' do
      ResearchPlansScreen.find_by(research_plan_id: plan.id).destroy
      expect(finder.call('screen' => [screen.id])).to eq([])
    end
  end

  it 'returns nothing without queries for an empty frontier' do
    expect(count_queries { expect(finder.call({})).to eq([]) }).to eq(0)
  end

  it 'skips lookups whose types are absent' do
    screen_id = screen.id
    expect(count_queries { finder.call('screen' => [screen_id]) }).to eq(2)
  end

  it 'uses 3 queries for a full frontier' do
    frontier = { 'research_plan' => [plan.id], 'screen' => [screen.id], 'wellplate' => [wellplate.id] }
    expect(count_queries { finder.call(frontier) }).to eq(3)
  end
end
