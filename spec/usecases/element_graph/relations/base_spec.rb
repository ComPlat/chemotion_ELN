# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Usecases::ElementGraph::Relations::Base do
  it 'stores the access object' do
    access = Object.new
    expect(described_class.new(access).access).to be(access)
    expect(described_class.new.access).to be_nil
  end

  it 'requires subclasses to implement call' do
    expect { described_class.new.call({}) }.to raise_error(NotImplementedError)
  end

  it 'lists every registered finder as a Base subclass' do
    finders = Usecases::ElementGraph::Relations.all
    expect(finders).not_to be_empty
    expect(finders).to all(be < described_class)
  end
end
