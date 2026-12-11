# frozen_string_literal: true

# == Schema Information
#
# Table name: profiles
#
#  id                      :integer          not null, primary key
#  curation                :integer          default(2)
#  data                    :jsonb            not null
#  deleted_at              :datetime
#  show_external_name      :boolean          default(FALSE)
#  show_sample_name        :boolean          default(FALSE)
#  show_sample_short_label :boolean          default(FALSE)
#  created_at              :datetime         not null
#  updated_at              :datetime         not null
#  user_id                 :integer          not null
#
# Indexes
#
#  index_profiles_on_deleted_at  (deleted_at)
#  index_profiles_on_user_id     (user_id)
#
require 'rails_helper'

RSpec.describe Profile do
  describe '.default_layouts' do
    it 'serves the profile_default.* settings with string keys, as data stores them', :aggregate_failures do
      layouts = described_class.default_layouts

      expect(layouts['layout']).to include('sample' => 1, 'vessel' => -1300)
      expect(layouts['layout_detail_sample']).to be_a(Hash)
      expect(layouts.keys).to all(start_with('layout'))
    end
  end

  describe 'a new profile' do
    around do |example|
      saved = ENV.fetch('PROFILE_DEFAULT__LAYOUT', nil)
      example.run
    ensure
      saved ? ENV['PROFILE_DEFAULT__LAYOUT'] = saved : ENV.delete('PROFILE_DEFAULT__LAYOUT')
    end

    it 'stores the default element list layout, but not the detail layouts', :aggregate_failures do
      data = create(:person).profile.reload.data

      expect(data['layout']).to eq(described_class.default_layouts['layout'])
      expect(data.keys.grep(/\Alayout_detail_/)).to be_empty
    end

    it 'takes the element list layout from the configuration' do
      ENV['PROFILE_DEFAULT__LAYOUT'] = '{"sample": 2, "reaction": 1}'

      expect(create(:person).profile.reload.data['layout']).to eq('sample' => 2, 'reaction' => 1)
    end
  end
end
