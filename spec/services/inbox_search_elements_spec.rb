# frozen_string_literal: true

require 'rails_helper'

RSpec.describe InboxSearchElements do
  let(:user) { create(:person) }
  let(:collection) { create(:collection, user: user) }
  let(:reaction) { create(:reaction, name: 'unrelated reaction', creator: user) }

  before do
    %w[JB-R23-A JB-R23-B].each do |name|
      sample = create(:sample, name: name, creator: user, collections: [collection])
      create(:reactions_product_sample, reaction: reaction, sample: sample)
    end
  end

  describe '.call for samples' do
    %i[substring anchored].each do |mode|
      it "preloads reactions_samples (#{mode} match)" do
        samples = described_class.call(
          search_string: mode == :anchored ? 'JB-R23-A.pdf' : 'JB-R23.pdf',
          current_user: user,
          element: :sample,
          anchored: mode == :anchored,
        )

        expect(samples).not_to be_empty
        expect(samples).to all(satisfy { |s| s.association(:reactions_samples).loaded? })
      end
    end
  end
end
