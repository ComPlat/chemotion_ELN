# frozen_string_literal: true

# == Schema Information
#
# Table name: profiles
#
#  id                      :integer          not null, primary key
#  show_external_name      :boolean          default(FALSE)
#  user_id                 :integer          not null
#  deleted_at              :datetime
#  created_at              :datetime         not null
#  updated_at              :datetime         not null
#  data                    :jsonb            not null
#  curation                :integer          default(2)
#  show_sample_name        :boolean          default(FALSE)
#  show_sample_short_label :boolean          default(FALSE)
#
# Indexes
#
#  index_profiles_on_deleted_at  (deleted_at)
#  index_profiles_on_user_id     (user_id)
#

class Profile < ApplicationRecord
  acts_as_paranoid

  belongs_to :user

  before_create :set_default

  scope :novnc, -> { where("\"data\"->>'novnc' is distinct from null") }

  # Layout defaults (profile_default.* in app_config.yml: 'layout', 'layout_detail_sample', …).
  def self.default_layouts
    AppConfig
      .new
      .configuration_items
      .select { |item| item.key.start_with?('profile_default.') }
      .each_with_object(ActiveSupport::HashWithIndifferentAccess.new) do |item, configured_values|
        partial_key = item.key.split('.').last
        configured_values[partial_key] = item.value
      end.compact
  end

  def computed_props
    data&.dig('computed_props')
  end

  def enable_computed_props
    if data.nil?
      self.data = { computed_props: { enable: true } }
    else
      data['computed_props'] = {} if data['computed_props'].nil?
      data['computed_props']['enable'] = true
    end

    save!
  end

  def disabled_computed_props
    if data.nil?
      self.data = { computed_props: { enable: false } }
    else
      data['computed_props'] = {} if data['computed_props'].nil?
      data['computed_props']['enable'] = false
    end

    save!
  end

  # Default element tab layout of this instance (profile_default.layout).
  #
  # @return [Hash{String => Integer}]
  def self.default_layout
    default_layouts['layout'] || {}
  end

  private

  def set_default
    return unless user.is_a?(Person)

    data_default_chmo
    data_default_bool
    data_default_layout
  end

  def data_default_chmo
    file = Rails.root.join('db/chmo.default.profile.json')
    result = JSON.parse(File.read(file, encoding: 'bom|utf-8')) if File.file?(file)
    return if result.nil? || result['ols_terms'].nil?

    data['chmo'] = result['ols_terms']
  end

  def data_default_bool
    data['inbox_auto'] = false
    data['inbox_manual'] = true
  end

  # The detail layouts are not stored: ProfileAPI fills them in on read, so a changed default reaches every
  # profile whose owner never arranged them.
  def data_default_layout
    return if data['layout'].present?

    defaults = self.class.default_layout
    # Never persist a blank layout — that would leave the user with no tabs.
    return if defaults.blank?

    data['layout'] = defaults
  end
end
