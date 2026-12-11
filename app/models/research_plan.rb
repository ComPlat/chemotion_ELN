# frozen_string_literal: true

# == Schema Information
#
# Table name: research_plans
#
#  id          :integer          not null, primary key
#  body        :jsonb
#  created_by  :integer          not null
#  deleted_at  :datetime
#  name        :string           not null
#  short_label :string
#  created_at  :datetime         not null
#  updated_at  :datetime         not null
#

class ResearchPlan < ApplicationRecord
  PREFIX = 'RP'

  has_logidze
  acts_as_paranoid
  include ElementUIStateScopes
  include Collectable
  include Taggable
  include Labimotion::Segmentable

  belongs_to :creator, foreign_key: :created_by, class_name: 'User'
  validates :creator, :name, presence: true

  scope :by_name, ->(query) { where('name ILIKE ?', "%#{sanitize_sql_like(query)}%") }
  scope :includes_for_list_display, -> { includes(:attachments, :comments) }
  scope :by_sample_ids, lambda { |ids|
    joins('CROSS JOIN jsonb_array_elements(body) AS element')
      .where("(element -> 'value'->> 'sample_id')::INT = ANY(array[?]::int[])", ids)
  }
  scope :by_reaction_ids, lambda { |ids|
    joins('CROSS JOIN jsonb_array_elements(body) AS element')
      .where("(element -> 'value'->> 'reaction_id')::INT = ANY(array[?]::int[])", ids)
  }
  scope :sample_ids_by_research_plan_ids, lambda { |ids|
    select("(element -> 'value'->> 'sample_id') AS sample_id")
      .joins('CROSS JOIN jsonb_array_elements(body) AS element')
      .where(id: ids)
      .where("(element -> 'value'->> 'sample_id')::INT IS NOT NULL")
  }
  scope :reaction_ids_by_research_plan_ids, lambda { |ids|
    select("(element -> 'value'->> 'reaction_id') AS reaction_id")
      .joins('CROSS JOIN jsonb_array_elements(body) AS element')
      .where(id: ids)
      .where("(element -> 'value'->> 'reaction_id')::INT IS NOT NULL")
  }
  scope :by_literature_ids, ->(ids) { joins(:literals).where(literals: { literature_id: ids }) }

  before_create :set_short_label
  after_create :create_root_container

  has_one :container, as: :containable
  has_one :research_plan_metadata, dependent: :destroy
  has_many :collections_research_plans, inverse_of: :research_plan, dependent: :destroy
  has_many :collections, through: :collections_research_plans
  has_many :attachments, as: :attachable
  has_many :comments, as: :commentable, dependent: :destroy

  has_many :research_plans_wellplates, dependent: :destroy
  has_many :wellplates, through: :research_plans_wellplates

  has_many :research_plans_screens, dependent: :destroy
  has_many :screens, through: :research_plans_screens

  has_many :literals, as: :element, dependent: :destroy
  has_many :literatures, through: :literals

  before_destroy :delete_attachment
  accepts_nested_attributes_for :collections_research_plans

  attr_accessor :can_copy

  unless Dir.exist?(path = Rails.root.to_s + '/public/images/research_plans')
    Dir.mkdir path
  end

  def preview_attachment
    image_atts = attachments.select(&:type_image?)
    image_atts[0] || attachments[0]
  end

  def self.legacy_image_filename?(name)
    name.is_a?(String) && name.match?(/\A[\w-]+(?:\.[\w-]+)+\z/)
  end

  def create_root_container
    return unless container.nil?

    self.container = Container.create_root_container
  end

  def analyses
    container ? container.analyses : Container.none
  end

  def svg_files
    # the API stores the body as sent: it can hold null entries, and ketcher fields without a value
    Array(body).select { |field| field.is_a?(Hash) && field['type'] == 'ketcher' }
               .filter_map { |field| field.dig('value', 'svg_file') }
  end

  def update_body_attachments(replacements)
    body&.each do |field|
      next unless field['type'] == 'image'
      next unless (identifier = replacements[field.dig('value', 'public_name')])

      field['id'] = SecureRandom.uuid
      field['value']['public_name'] = identifier
    end

    save! if changed?
  end

  def set_short_label
    counter = creator.increment_counter 'research_plans' # rubocop:disable Rails/SkipsModelValidations
    user_label = creator.name_abbreviation

    self.short_label = "#{user_label}-#{PREFIX}#{counter}"
  end

  private

  def delete_attachment
    if Rails.env.production?
      attachments.each do |attachment|
        attachment.delay(run_at: 96.hours.from_now, queue: 'attachment_deletion').destroy!
      end
    else
      attachments.each(&:destroy!)
    end
  end
end
