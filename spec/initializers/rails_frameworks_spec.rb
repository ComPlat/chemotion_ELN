# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Rails frameworks' do # rubocop:disable RSpec/DescribeClass
  %w[ActiveStorage ActionText ActionMailbox ActionCable].each do |name|
    it "does not load #{name}" do
      expect { Object.const_get(name) }.to raise_error(NameError)
    end
  end
end
