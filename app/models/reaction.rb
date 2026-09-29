# frozen_string_literal: true

# == Schema Information
#
# Table name: reactions
#
#  id                     :integer          not null, primary key
#  concentration_mode     :string           default("solvents_only"), not null
#  conditions             :string
#  created_by             :integer
#  dangerous_products     :string           default([]), is an Array
#  deleted_at             :datetime
#  description            :text
#  duration               :string
#  gaseous                :boolean          default(FALSE)
#  name                   :string
#  observation            :text
#  origin                 :jsonb
#  ph_operator            :string           default("="), not null
#  ph_value               :float
#  plain_text_description :text
#  plain_text_observation :text
#  purification           :string           default([]), is an Array
#  reaction_svg_file      :string
#  reaction_type          :string           default("standard"), not null
#  rf_value               :string
#  rinchi_long_key        :text
#  rinchi_short_key       :string
#  rinchi_string          :text
#  rinchi_web_key         :string
#  role                   :string
#  rxno                   :string
#  short_label            :string
#  solvent                :string
#  status                 :string
#  temperature            :jsonb
#  timestamp_start        :string
#  timestamp_stop         :string
#  tlc_description        :text
#  tlc_solvents           :string
#  use_reaction_volume    :boolean          default(FALSE), not null
#  lock_reaction_volume   :boolean          default(FALSE), not null
#  variations             :jsonb
#  vessel_size            :jsonb
#  volume                 :decimal(10, 4)
#  weight_percentage      :boolean          default(FALSE)
#  created_at             :datetime         not null
#  updated_at             :datetime         not null
#
# Indexes
#
#  index_reactions_on_deleted_at        (deleted_at)
#  index_reactions_on_rinchi_short_key  (rinchi_short_key)
#  index_reactions_on_rinchi_web_key    (rinchi_web_key)
#  index_reactions_on_role              (role)
#  index_reactions_on_rxno              (rxno)
#

# rubocop:disable Metrics/ClassLength
class Reaction < ApplicationRecord
  enum reaction_type: {
    standard: 'standard',
    interaction: 'interaction',
  }

  NUMERIC_TEMPERATURE_TEXT_PATTERN =
    /\A-?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:\s*(?:~|-|–|to)\s*-?(?:\d+(?:[.,]\d*)?|[.,]\d+))?\z/i.freeze

  ENVIRONMENT_FIELDS = %w[temperature humidity air_pressure].freeze
  ENVIRONMENT_NUMBER_PATTERN = /\A-?(?:\d+(?:\.\d*)?|\.\d+)\z/.freeze

  has_logidze
  acts_as_paranoid
  include ElementUIStateScopes
  include PgSearch::Model
  include Collectable
  include ElementCodes
  include Taggable
  include ReactionRinchi
  include ReactionVariationMaterialKeys
  include Labimotion::Segmentable

  serialize :description, Hash
  serialize :observation, Hash

  multisearchable against: %i[name short_label rinchi_string]

  attr_accessor :can_copy

  # search scopes for exact matching
  pg_search_scope :search_by_reaction_name, against: :name
  pg_search_scope :search_by_reaction_short_label, against: :short_label
  pg_search_scope :search_by_reaction_rinchi_string, against: :rinchi_string

  pg_search_scope :search_by_sample_name, associated_against: {
    samples: :name,
  }

  pg_search_scope :search_by_iupac_name, associated_against: {
    sample_molecules: :iupac_name,
  }

  pg_search_scope :search_by_inchistring, associated_against: {
    sample_molecules: :inchistring,
  }

  pg_search_scope :search_by_cano_smiles, associated_against: {
    sample_molecules: :cano_smiles,
  }

  pg_search_scope :search_by_substring, against: :name, associated_against: {
    samples: :name,
    sample_molecules: :iupac_name,
  }, using: { trigram: { threshold: 0.0001 } }

  # scopes for suggestions
  scope :by_name, ->(query) { where('name ILIKE ?', "%#{sanitize_sql_like(query)}%") }
  scope :by_short_label, ->(query) { where('short_label ILIKE ?', "%#{sanitize_sql_like(query)}%") }
  scope :by_rinchi_string, ->(query) { where('rinchi_string ILIKE ?', "%#{sanitize_sql_like(query)}%") }
  scope :by_material_ids, ->(ids) { joins(:starting_materials).where(samples: { id: ids }) }
  scope :by_solvent_ids, ->(ids) { joins(:solvents).where(samples: { id: ids }) }
  scope :by_reactant_ids, ->(ids) { joins(:reactants).where(samples: { id: ids }) }
  scope :by_product_ids,  ->(ids) { joins(:products).where(samples: { id: ids }) }
  scope :by_sample_ids, ->(ids) { joins(:reactions_samples).where(reactions_samples: { sample_id: ids }) }
  scope :by_literature_ids, ->(ids) { joins(:literals).where(literals: { literature_id: ids }) }
  scope :by_status, ->(query) { where('reactions.status ILIKE ?', "%#{sanitize_sql_like(query)}%") }
  scope :search_by_reaction_status, ->(query) { where(status: query) }
  scope :search_by_reaction_rinchi_string, ->(query) { where(rinchi_string: query) }
  scope :includes_for_list_display, -> { includes(:tag, :comments) }

  has_many :collections_reactions, dependent: :destroy
  has_many :collections, through: :collections_reactions
  accepts_nested_attributes_for :collections_reactions

  has_many :reactions_samples, dependent: :destroy
  has_many :samples, through: :reactions_samples, source: :sample
  has_many :sample_molecules, through: :samples, source: :molecule

  has_many :reactions_starting_material_samples, -> { order(position: :asc) }, dependent: :destroy
  has_many :starting_materials, through: :reactions_starting_material_samples, source: :sample
  has_many :starting_material_molecules, through: :starting_materials, source: :molecule

  has_many :reactions_solvent_samples, -> { order(position: :asc) }, dependent: :destroy
  has_many :solvents, through: :reactions_solvent_samples, source: :sample
  has_many :solvent_molecules, through: :solvents, source: :molecule

  has_many :reactions_purification_solvent_samples, -> { order(position: :asc) },
           dependent: :destroy
  has_many :purification_solvents,
           through: :reactions_purification_solvent_samples,
           source: :sample
  has_many :purification_solvents_molecules,
           through: :reactions_purification_solvent_samples,
           source: :sample

  has_many :reactions_reactant_samples, -> { order(position: :asc) }, dependent: :destroy
  has_many :reactants, through: :reactions_reactant_samples, source: :sample
  has_many :reactant_molecules, through: :reactants, source: :molecule

  has_many :reactions_reactant_sbmm_samples,
           -> { order(position: :asc) },
           inverse_of: :reaction,
           dependent: :destroy
  has_many :reactant_sbmm_samples,
           through: :reactions_reactant_sbmm_samples,
           source: :sequence_based_macromolecule_sample

  has_many :reactions_product_samples, -> { order(position: :asc) }, dependent: :destroy
  has_many :products, through: :reactions_product_samples, source: :sample
  has_many :product_molecules, through: :products, source: :molecule

  has_many :literals, as: :element, dependent: :destroy
  has_many :literatures, through: :literals

  has_many :private_notes, as: :noteable, dependent: :destroy
  has_many :comments, as: :commentable, dependent: :destroy

  belongs_to :creator, foreign_key: :created_by, class_name: 'User'

  before_validation :set_default_reaction_type
  before_validation :synchronize_legacy_reaction_volume_flag
  before_validation :normalize_environment_values
  before_save :update_svg_file!
  before_save :cleanup_array_fields
  before_save :scrub
  before_save :auto_format_temperature!
  before_save :normalize_variations
  around_save :update_fields_to_plain_text, if: -> { description_changed? || observation_changed? }
  before_create :auto_set_short_label

  after_create :update_counter

  has_one :container, as: :containable

  CONCENTRATION_MODES = %w[solvents_only combined reaction_volume].freeze

  validates :reaction_type, inclusion: { in: Reaction.reaction_types.keys }
  validates :concentration_mode, inclusion: { in: CONCENTRATION_MODES }
  validate :validate_environment_values

  # Temporary compatibility API. concentration_mode remains authoritative.
  def use_reaction_volume # rubocop:disable Naming/PredicateMethod
    concentration_mode == 'reaction_volume'
  end

  def self.get_associated_samples(reaction_ids)
    ReactionsSample.where(reaction_id: reaction_ids).pluck(:sample_id)
  end

  def analyses
    container ? container.analyses : []
  end

  def auto_format_temperature!
    valueUnitCheck = (temperature['valueUnit'] =~ /^(°C|°F|K)$/).present?
    temperature['valueUnit'] = '°C' unless valueUnitCheck

    temperature['data'].each do |t|
      valid_time = (t['time'] =~ /^((?:\d\d):[0-5]\d:[0-5]\d$)/i).present?
      t['time'] = '00:00:00' unless valid_time
      t['value'] = t['value'].gsub(/[^0-9.-]/, '')
    end
  end

  def temperature_display
    user_text = (temperature && temperature['userText']) || ''
    return user_text if user_text != ''

    temperature_data_display
  end

  # Returns the displayed temperature with its unit when the value is numeric.
  #
  # The numeric grammar is aligned with the JS +Reaction#temperature_display_with_unit+ getter,
  # so the on-screen editor and server-composed outputs agree on whether to append a unit.
  # Free text such as +reflux+ is returned unchanged.
  #
  # @return [String] the temperature display, with its unit appended when numeric
  def temperature_display_with_unit
    tp = temperature_display
    return '' if tp.empty?

    numeric = NUMERIC_TEMPERATURE_TEXT_PATTERN.match?(tp.strip)
    numeric ? "#{tp} #{temperature['valueUnit']}" : tp
  end

  def description_contents
    description['ops'].pluck('insert').join
  end

  def observation_contents
    observation['ops'].pluck('insert').join
  end

  def update_svg_file!
    if legacy_inline_svg?
      persist_legacy_inline_svg!
    else
      begin
        self.reaction_svg_file = scheme_composer.compose_reaction_svg_and_save
      rescue StandardError => _e
        Rails.logger.info('**** SVG::ReactionComposer failed ***')
      end
    end
    cleanup_previous_svg_file!
    reaction_svg_file
  end

  # A freshly composed, report-styled scheme (larger text; solvents/temperature/duration/conditions/
  # yield overlaid on the arrow, see SVG::ReactionComposer's `is_report` option) — as opposed to
  # #reaction_svg_file, which is the plain persisted scheme. Not persisted to the reaction itself;
  # returns the raw SVG string, or nil if composition fails.
  def compose_report_scheme_svg
    scheme_composer(is_report: true).compose_reaction_svg
  rescue StandardError => e
    Rails.logger.info('**** SVG::ReactionComposer failed (report scheme) ***')
    Rails.logger.info(e.message)
    nil
  end

  # return the full path of the svg file if it exists in the public folder otherwise nil.
  def current_svg_full_path
    file_path = Rails.public_path.join('images', 'reactions', reaction_svg_file)
    File.file?(file_path) ? file_path : nil
  end

  def yield_amount(sample_id)
    ReactionsProductSample.find_by(reaction_id: id, sample_id: sample_id).try(:equivalent)
  end

  def solvents_in_svg
    names = solvents.map(&:preferred_label)
    names.presence || [solvent]
  end

  def cleanup_array_fields
    self.dangerous_products = dangerous_products.compact_blank
    self.purification = purification.compact_blank
  end

  def auto_set_short_label
    return if short_label.present?

    prefix = creator.reaction_name_prefix
    counter = creator.counters['reactions'].succ
    self.short_label = "#{creator.initials}-#{prefix}#{counter}"
  end

  def update_counter
    creator.increment_counter 'reactions'
  end

  def scrub
    return if temperature&.fetch('userText', nil).blank?

    self.temperature = temperature.merge('userText' => scrubber(temperature['userText']))

    # Conditions are not scrubbed: plain text may contain "<" or ">" (e.g. "pH < 7");
    # scrub_xml would strip them. Conditions are escaped at display time.
  end

  # Variations are a list, ordered by `idx`: see db/schemas/reaction_variations.schema.json.
  # Rows written before that change were an object keyed by variation UUID, which is only still
  # reachable here for a database that has not run
  # db/migrate/20260731120000_convert_reaction_variations_to_diff_list.rb yet.
  def variations
    raw = self[:variations]
    # The legacy object is keyed by uuid, so its order is arbitrary:
    # sort by the sequential variation id (creation order).
    return raw.values.sort_by { |variation| variation['id'].to_i } if raw.is_a?(Hash)

    raw || []
  end

  def assign_attachment_to_variation(variation_number, analysis_id)
    assign_attachments_to_variations([[variation_number, analysis_id]])
  end

  # Batches multiple [variation_number, analysis_id] links into a single save, so bulk
  # attachment uploads don't pay a separate Reaction#update (and logidze version) per file.
  #
  # TODO: this is a non-atomic read-modify-write on the whole `variations` column - two
  # concurrent saves for the same reaction can each read the same pre-update state, and
  # whichever `update` commits last silently drops the other's link. Now hit on every
  # dataset attachment upload rather than only the rare manual inbox-assign action, so it's
  # worth revisiting (optimistic locking via lock_version, or a targeted jsonb update).
  def assign_attachments_to_variations(pairs)
    current_variations = variations
    changed = pairs.count { |number, analysis_id| link_variation?(current_variations, number, analysis_id) }

    update(variations: current_variations) if changed.positive?
  end

  private

  def normalize_environment_number(value)
    number = case value
             when NilClass, String then value.to_s.strip.tr(',−', '.-')
             when Integer then value.to_s
             when Float, BigDecimal then BigDecimal(value.to_s).to_s('F')
             end
    return number if number == ''

    number if ENVIRONMENT_NUMBER_PATTERN.match?(number.to_s) && number.to_f.finite?
  end

  def normalize_environment_values
    return unless environment.is_a?(Hash)

    normalized = self.class.column_defaults.fetch('environment').deep_dup.deep_merge(environment.deep_stringify_keys)
    ENVIRONMENT_FIELDS.each do |field|
      reading = normalized[field]
      next unless reading.is_a?(Hash) && reading.key?('value')

      number = normalize_environment_number(reading['value'])
      reading['value'] = number unless number.nil?
    end
    self.environment = normalized
  end

  def validate_environment_values
    return if environment.nil?

    unless environment.is_a?(Hash)
      errors.add(:environment, 'must be an object')
      return
    end

    ENVIRONMENT_FIELDS.each do |field|
      next unless environment.key?(field)

      reading = environment[field]
      next if valid_environment_reading?(field, reading)

      errors.add(:environment, "#{field.humanize.downcase} must be a decimal number")
    end
  end

  def valid_environment_reading?(field, reading)
    return false unless reading.is_a?(Hash)
    return true unless reading.key?('value')

    number = normalize_environment_number(reading['value'])
    !number.nil? && (field == 'temperature' || !number.start_with?('-'))
  end

  def temperature_data_display
    array_data = temperature&.[]('data')
    return '' if array_data.blank?

    min_entry, max_entry = array_data.minmax_by { |entry| entry['value'].to_f }
    min_temp = min_entry['value']
    max_temp = max_entry['value']

    return '' if min_temp.nil? || max_temp.nil?
    return min_temp.to_s if min_temp == max_temp

    "#{min_temp} ~ #{max_temp}"
  end

  # `variation_number` is the N of a `-vN` file name suffix (or the inbox's "V<N>"): the number the
  # grid labels a row by, which is its `idx`. The row's `id` is a UUID nobody types into a file name.
  def link_variation?(current_variations, variation_number, analysis_id)
    number = variation_number.to_s
    return false unless number.match?(/\A\d+\z/)

    # to_i then to_s, so a zero padded suffix ('-v03') still names row 3.
    variation = current_variations.find { |v| v['idx'].to_s == number.to_i.to_s }
    return false unless variation

    # Linked analyses sit on the variation itself now, not under `metadata`.
    variation['analyses'] ||= []
    return false if variation['analyses'].include?(analysis_id)

    variation['analyses'] << analysis_id
    true
  end

  def legacy_inline_svg?
    reaction_svg_file.present? && reaction_svg_file.end_with?('</svg>')
  end

  def persist_legacy_inline_svg!
    svg_file_name = "#{SecureRandom.hex(64)}.svg"
    Rails.public_path.join('images', 'reactions', svg_file_name).write(reaction_svg_file)
    self.reaction_svg_file = svg_file_name
  end

  def cleanup_previous_svg_file!
    return unless reaction_svg_file_changed? && reaction_svg_file_was.present?

    file_was = Rails.public_path.join('images', 'reactions', reaction_svg_file_was)
    return unless Reaction.where(reaction_svg_file: reaction_svg_file_was).length < 2 && File.exist?(file_was)

    File.delete(file_was)
  end

  def scheme_composer(is_report: false)
    composer_options = {
      temperature: temperature_display_with_unit,
      duration: duration,
      solvents: solvents_in_svg,
      conditions: conditions,
      show_yield: !interaction?,
      is_report: is_report,
    }
    composer_class = interaction? ? SVG::ProductsComposer : SVG::ReactionComposer
    composer_class.new(scheme_materials_svg_paths, composer_options)
  end

  def scheme_materials_svg_paths
    paths = {}
    {
      starting_materials: :reactions_starting_material_samples,
      reactants: :reactions_reactant_samples,
      products: :reactions_product_samples,
    }.each do |prop, resource|
      paths[prop] = scheme_material_svg_paths(resource, prop)
    end
    # SBMM reactants are stored in a separate association, so append them explicitly.
    paths[:reactants] += reactant_sbmm_samples.map { |sbmm_sample| [sbmm_sample.svg_text_path] }
    paths
  end

  def scheme_material_svg_paths(resource, prop)
    public_send(resource).includes(sample: :molecule).map do |reactions_sample|
      sample = reactions_sample.sample
      params = [sample.get_svg_path]
      params[0] = sample.svg_text_path if reactions_sample.show_label
      params.append(yield_amount(sample.id)) if prop == :products
      params
    end
  end

  def set_default_reaction_type
    self.reaction_type = 'standard' if reaction_type.blank?
  end

  def synchronize_legacy_reaction_volume_flag
    self[:use_reaction_volume] = concentration_mode == 'reaction_volume'
  end

  def scrubber(value)
    Chemotion::Sanitizer.scrub_xml(value)
  end

  # Keeps the column at the shape db/schemas/reaction_variations.schema.json describes: a list whose
  # rows each have an id, a number and a diff. It used to key the list by UUID into an object
  # instead, which the column can no longer hold - the list order is what orders the rows, and an
  # object would lose it, since jsonb sorts its keys.
  #
  # `idx` is only filled in where it is missing: it is the number the row is known by, not its
  # position, so renumbering here would relabel rows behind the user's back.
  def normalize_variations
    list = self[:variations]
    list = list.values if list.is_a?(Hash)

    self[:variations] = Array(list).each_with_index.map do |item, index|
      next item unless item.is_a?(Hash)

      item = item.dup
      item['id'] = item['uuid'].presence || SecureRandom.uuid if item['id'].blank?
      item['idx'] = index unless item['idx'].is_a?(Integer)
      item['data'] ||= {}
      item
    end
  end

  def update_fields_to_plain_text
    description_changed = description_changed?
    observation_changed = observation_changed?
    yield
    update_to_plain_text(description_changed, observation_changed)
  end

  # rubocop:disable Rails/SkipsModelValidations
  def update_to_plain_text(description_changed, observation_changed)
    update_columns(
      {
        plain_text_observation: observation_changed.presence && Chemotion::QuillToPlainText.convert(observation),
        plain_text_description: description_changed.presence && Chemotion::QuillToPlainText.convert(description),
      }.compact,
    )
  # NB: we don't want to raise an error if the conversion fails
  rescue StandardError => e
    Rails.logger.error("Error converting quill to plain text: #{e}")
  end
  # rubocop:enable Rails/SkipsModelValidations

  handle_asynchronously :update_to_plain_text, queue: 'plain_text_reaction'

  def full_svg_path(svg_file_name = reaction_svg_file)
    return unless svg_file_name

    Rails.public_path.join('images/reactions', svg_file_name)
  end
end
# rubocop:enable Metrics/ClassLength
