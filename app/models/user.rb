# frozen_string_literal: true

# == Schema Information
#
# Table name: users
#
#  id                        :integer          not null, primary key
#  account_active            :boolean
#  allocated_space           :bigint           default(0)
#  confirmation_sent_at      :datetime
#  confirmation_token        :string
#  confirmed_at              :datetime
#  consumed_timestep         :integer
#  counters                  :hstore           not null
#  current_sign_in_at        :datetime
#  current_sign_in_ip        :inet
#  deleted_at                :datetime
#  email                     :string           default(""), not null
#  encrypted_otp_secret      :string
#  encrypted_otp_secret_iv   :string
#  encrypted_otp_secret_salt :string
#  encrypted_password        :string           default(""), not null
#  failed_attempts           :integer          default(0), not null
#  first_name                :string           not null
#  last_name                 :string           not null
#  last_sign_in_at           :datetime
#  last_sign_in_ip           :inet
#  layout                    :hstore           not null
#  locked_at                 :datetime
#  matrix                    :integer          default(0)
#  name                      :string
#  name_abbreviation         :string(12)
#  otp_backup_codes          :string           is an Array
#  otp_required_for_login    :boolean
#  providers                 :jsonb
#  reaction_name_prefix      :string(3)        default("R")
#  remember_created_at       :datetime
#  reset_password_sent_at    :datetime
#  reset_password_token      :string
#  sign_in_count             :integer          default(0), not null
#  type                      :string           default("Person")
#  unconfirmed_email         :string
#  unlock_token              :string
#  used_space                :bigint           default(0)
#  created_at                :datetime         not null
#  updated_at                :datetime         not null
#  selected_device_id        :integer
#
# Indexes
#
#  index_users_on_confirmation_token    (confirmation_token) UNIQUE
#  index_users_on_deleted_at            (deleted_at)
#  index_users_on_email                 (email) UNIQUE
#  index_users_on_name_abbreviation     (name_abbreviation) UNIQUE WHERE (name_abbreviation IS NOT NULL)
#  index_users_on_reset_password_token  (reset_password_token) UNIQUE
#  index_users_on_unlock_token          (unlock_token) UNIQUE
#

# rubocop: disable Metrics/ClassLength, Metrics/CyclomaticComplexity
# rubocop: disable Metrics/AbcSize
# rubocop: disable Metrics/PerceivedComplexity

class User < ApplicationRecord
  attr_writer :login
  attr_accessor :provider, :uid

  acts_as_paranoid
  # Include default devise modules. Others available are: :timeoutable

  # :two_factor_authenticatable includes :database_authenticatable and is the only
  # password sign in strategy.
  devise :registerable, :confirmable,
         :recoverable, :rememberable, :trackable, :validatable,
         :lockable, :omniauthable,
         :two_factor_authenticatable,
         authentication_keys: [:login],
         otp_secret_encryption_key: Rails.application.config.otp_secret_encryption_key

  # Older installations may have duplicate profiles from concurrent first requests.
  # Always read and update the same record, even after its data changes.
  has_one :profile, -> { order(:id) }, dependent: :destroy, inverse_of: :user
  has_one :container, as: :containable

  has_many :collections
  has_many :samples, -> { unscope(:order).distinct }, through: :collections
  has_many :reactions, through: :collections
  has_many :wellplates, through: :collections
  has_many :screens, through: :collections
  has_many :research_plans, through: :collections
  has_many :vessels, through: :collections
  # created vessels will be kept when the creator goes (dependent: nil).
  has_many :created_vessels, class_name: 'Vessel', inverse_of: :creator, dependent: nil
  has_many :cellline_samples, through: :collections
  has_many :device_descriptions, through: :collections
  has_many :sequence_based_macromolecule_samples, through: :collections

  has_many :samples_created, foreign_key: :created_by, class_name: 'Sample'

  has_many :users_devices, dependent: :destroy
  has_many :devices, through: :users_devices
  # belongs_to :selected_device, class_name: 'Device'

  has_many :reports_users
  has_many :reports, through: :reports_users

  has_many :user_affiliations, dependent: :destroy
  has_many :affiliations, through: :user_affiliations
  has_many :affiliation_suggestions, dependent: :destroy

  has_many :computed_props

  has_many :text_templates, dependent: :destroy
  has_one  :user_llm_setting,          dependent: :destroy
  has_many :user_task_model_mappings,  dependent: :destroy
  # The user's OWN LLM providers (LlmProvider scope 'user'). The institution
  # provider is not one of these — it belongs to no user.
  has_many :llm_providers, -> { where(scope: 'user').order(:id) }, inverse_of: :user, dependent: :destroy

  has_one :sample_text_template, dependent: :destroy
  has_one :reaction_text_template, dependent: :destroy
  has_one :reaction_description_text_template, dependent: :destroy
  has_one :screen_text_template, dependent: :destroy
  has_one :wellplate_text_template, dependent: :destroy
  has_one :research_plan_text_template, dependent: :destroy
  has_one :device_description_text_template, dependent: :destroy
  has_many :element_text_templates, dependent: :destroy
  has_many :calendar_entries, foreign_key: :created_by, inverse_of: :creator, dependent: :destroy
  has_many :comments, foreign_key: :created_by, inverse_of: :creator, dependent: :destroy
  has_many :api_tokens, dependent: :destroy

  accepts_nested_attributes_for :affiliations, :profile

  validates :first_name, :last_name, presence: { allow_blank: false }

  validates :name_abbreviation, uniqueness: { message: 'is already in use.' }
  validate :name_abbreviation_reserved_list, on: :create
  validate :name_abbreviation_length, on: :create
  validate :name_abbreviation_format, on: :create
  validate :mail_checker

  # NB: only Persons and Admins can get a confirmation email and confirm their email.
  before_create :skip_confirmation_notification!, unless: proc { |user|
    %w[Person Admin].include?(user.type)
  }
  # NB: option to skip devise confirmable for Admins and Persons
  before_create :skip_confirmation!, if: proc { |user|
    %w[Person Admin].include?(user.type) &&
      self.class.allow_unconfirmed_access_for.nil?
  }
  before_create :set_account_active, if: proc { |user| %w[Person].include?(user.type) }

  after_create :create_chemotion_public_collection
  after_create :create_all_collection
  after_create :update_matrix
  after_create :send_welcome_email, if: proc { |user| %w[Person].include?(user.type) }
  after_create :set_default_avail_space
  # any (de)activation outside the administrator's lock and unlock clears the lock's mark
  before_update :clear_deactivated_by_lock, if: :will_save_change_to_account_active?
  after_update :invalidate_login_tokens!, if: :login_tokens_outdated?
  before_destroy :delete_data
  after_destroy :invalidate_login_tokens!
  after_restore :invalidate_login_tokens!

  scope :by_name, lambda { |query|
    where("LOWER(first_name) ILIKE ? OR LOWER(last_name) ILIKE ? OR LOWER(first_name || ' ' || last_name) ILIKE ?",
          "#{sanitize_sql_like(query.downcase)}%",
          "#{sanitize_sql_like(query.downcase)}%",
          "#{sanitize_sql_like(query.downcase)}%")
  }
  scope :persons, -> { where(type: 'Person') }

  scope :by_exact_name_abbreviation, lambda { |query, case_insensitive = false|
    if case_insensitive
      where('LOWER(name_abbreviation) = ?', sanitize_sql_like(query.downcase).to_s)
    else
      where(name_abbreviation: query)
    end
  }

  # Find user by an email address in a case insensitive way
  # @param [String] email
  # @return [ActiveRecord::Relation]
  scope :by_email, lambda { |query|
    where('LOWER(email) = ?', sanitize_sql_like(query.downcase.strip))
  }

  # try to find a user by exact match of name_abbreviation
  # fall back to insensitive match result unless multiple users are found.
  def self.try_find_by_name_abbreviation(name_abbreviation)
    result = by_exact_name_abbreviation(name_abbreviation).first # try exact match, should be unique
    if result.nil?
      case_insensitive_result = by_exact_name_abbreviation(name_abbreviation, case_insensitive: true)
      result = case_insensitive_result.size == 1 ? case_insensitive_result.first : nil
    end
    result
  end

  def login
    @login || name_abbreviation || email
  end

  # Optional: Generate QR code for the app
  def generate_qr_code
    issuer = 'Chemotion'
    label = email
    discard_undecryptable_otp_secret!
    if otp_secret.blank?
      self.otp_secret = User.generate_otp_secret
      save!
    end

    uri = otp_provisioning_uri(label, issuer: issuer)

    RQRCode::QRCode.new(uri).as_svg(module_size: 4)
  end

  def check_otp(otp_attempt)
    validate_and_consume_otp!(otp_attempt)
  end

  # devise-two-factor's validate_and_consume_otp! reads (decrypts) otp_secret
  # unconditionally, even for a blank/wrong code, so it is just as exposed to
  # an undecryptable ciphertext as generate_qr_code (see
  # discard_undecryptable_otp_secret!). Left unrescued, this crashes login,
  # the self-service email/password change form, and the 2FA verify/disable
  # requests with a 500 for any user whose stored secret predates an
  # OTP_SECRET_KEY rotation. Treat it as a failed OTP. The secret is not
  # discarded here: the sign in strategy checks the code before the password,
  # so a wrong password must not switch 2FA off. Users::SessionsController
  # discards it once the password is verified, and the user re-enrolls.
  def validate_and_consume_otp!(code, options = {})
    super
  rescue OpenSSL::Cipher::CipherError
    false
  end

  def self.find_first_by_auth_conditions(warden_conditions)
    conditions = warden_conditions.dup
    if (login = conditions.delete(:login))
      where(conditions).where(['name_abbreviation = :value OR lower(email) = lower(:value)', { value: login }]).first
    else
      where(conditions).first
    end
  end

  def active_for_authentication?
    super && account_active
  end

  # Whether a login token or an API token of this user may still be used: the account is
  # active, confirmed or within the confirmation period, and not locked by an administrator.
  # A lock after failed sign in attempts stops password sign in and new tokens only; tokens
  # issued before it keep working. A browser session follows active_for_authentication?,
  # as in Devise.
  #
  # @return [Boolean]
  def token_access_allowed?
    account_active && (confirmed? || confirmation_period_valid?) && !locked_by_admin
  end

  # An account an administrator locked is shown as locked.
  def inactive_message
    locked_by_admin ? :locked : super
  end

  # An account an administrator locked stays locked whatever locked_at says: the lock does
  # not expire after unlock_in, and only {#unlock_by_admin!} lifts it.
  #
  # @return [Boolean] true while the account is locked
  def access_locked?
    locked_by_admin || super
  end

  # Devise's unlock (after unlock_in, or with an unlock token) leaves an administrator's
  # lock in place; {#unlock_by_admin!} clears the mark first.
  #
  # @return [Boolean] false while an administrator's lock is in place, else Devise's result
  def unlock_access!
    return false if locked_by_admin

    super
  end

  # Locks the account for an administrator: it is also deactivated (when active) and its
  # login tokens end, without validations, in one transaction. Unlike a lock after failed
  # sign in attempts, it does not lift after unlock_in; it lasts until {#unlock_by_admin!}.
  #
  # @return [void]
  def lock_by_admin!
    transaction do
      lock_access!(send_instructions: false)
      # rubocop:disable Rails/SkipsModelValidations
      update_columns(locked_by_admin: true)
      update_columns(account_active: false, deactivated_by_lock: true) if account_active
      # rubocop:enable Rails/SkipsModelValidations
      invalidate_login_tokens!
    end
  end

  # Unlocks the account for an administrator, and reactivates it only when
  # {#lock_by_admin!} deactivated it; an account that was inactive before stays inactive.
  #
  # @return [void]
  def unlock_by_admin!
    transaction do
      # rubocop:disable Rails/SkipsModelValidations
      update_columns(locked_by_admin: false)
      unlock_access!
      update_columns(account_active: true, deactivated_by_lock: false) if deactivated_by_lock
      # rubocop:enable Rails/SkipsModelValidations
    end
  end

  # Clears the mark of {#lock_by_admin!} when the account is (de)activated otherwise, so
  # an unlock does not reactivate an account deactivated on purpose.
  #
  # @return [void]
  def clear_deactivated_by_lock
    self.deactivated_by_lock = false
  end

  # Login tokens carry the version of their kind (see Usecases::Authentication::BuildToken);
  # a token whose version differs from the user's is rejected. On this version all login
  # tokens are API tokens (POST /api/v1/public/token, /api/v1/authentication/token);
  # the browser kind is kept for the columns' compatibility with later versions.
  TOKEN_VERSION_COLUMNS = { browser: 'login_token_version', api: 'api_token_version' }.freeze

  # Fields whose change must end every login token issued before it (account_active and
  # confirmed_at only when the account is deactivated or loses its confirmation).
  # A lock after failed sign in attempts is not among them: it stops password sign in and
  # new tokens only (see token_access_allowed?).
  LOGIN_TOKEN_FIELDS = %w[
    encrypted_password encrypted_otp_secret otp_required_for_login account_active confirmed_at
  ].freeze

  # The current version of the user's login tokens of a kind.
  #
  # @param kind [Symbol, String] :browser or :api
  # @return [Integer] the version
  def token_version(kind)
    self[TOKEN_VERSION_COLUMNS.fetch(kind.to_sym)]
  end

  # Ends the login tokens of the given kinds. The versions are incremented in SQL, so
  # concurrent calls and stale objects never lose a bump.
  #
  # @param kinds [Array<Symbol, String>] :browser and/or :api; all kinds when empty
  # @return [void]
  def invalidate_login_tokens!(*kinds)
    columns = (kinds.presence || TOKEN_VERSION_COLUMNS.keys).map { |kind| TOKEN_VERSION_COLUMNS.fetch(kind.to_sym) }
    # User, not self.class: the same save may have changed the STI type
    scope = User.unscoped.where(id: id)
    increments = columns.map { |column| "#{column} = #{column} + 1" }.join(', ')
    scope.update_all(increments) # rubocop:disable Rails/SkipsModelValidations

    values = scope.pick(*columns)
    return if values.nil? # the row is gone (hard delete)

    columns.zip(Array.wrap(values)).each { |column, value| self[column] = value }
    clear_attribute_changes(columns)
  end

  # Whether the last save changed a field that ends the login tokens.
  #
  # @return [Boolean] true for a password or two-factor change, a deactivation or a lost
  #   confirmation
  def login_tokens_outdated?
    changed = LOGIN_TOKEN_FIELDS & saved_changes.keys
    # re-activating or confirming does not need new tokens
    changed.delete('account_active') if account_active
    changed.delete('confirmed_at') if confirmed_at.present?
    # a new secret counts only while two-factor sign in is on (not for a pending set up)
    changed.delete('encrypted_otp_secret') unless otp_required_for_login
    changed.any?
  end

  def name_abbr_config
    @name_abbr_config ||=
      Rails.configuration.respond_to?(:user_props) ? (Rails.configuration.user_props&.name_abbr || {}) : {}
  end

  def name_abbreviation_reserved_list
    return unless (name_abbr_config[:reserved_list] || []).include?(name_abbreviation)

    errors.add(:name_abbreviation, 'is reserved, please change')
  end

  def name_abbreviation_format
    format_abbr_default = /\A[a-zA-Z][a-zA-Z0-9\-_]*[a-zA-Z0-9]\Z/
    format_err_msg_default =
      "can be alphanumeric, middle '_' and '-' are allowed, but leading digit, or trailing '-' and '_' are not."

    format_abbr = name_abbr_config[:format_abbr].presence || format_abbr_default.presence
    format_err_msg = name_abbr_config[:format_abbr_err_msg].presence || format_err_msg_default.presence

    return if name_abbreviation&.match?(format_abbr)

    errors.add(:name_abbreviation, format_err_msg)
  end

  def name_abbreviation_length
    case type
    when 'Group'
      min_val = name_abbr_config[:length_group]&.first || 2
      max_val = name_abbr_config[:length_group]&.last || 5
    when 'Device'
      min_val = name_abbr_config[:length_device]&.first || 2
      max_val = name_abbr_config[:length_device]&.last || 5
    else
      min_val = name_abbr_config[:length_default]&.first || 2
      max_val = name_abbr_config[:length_default]&.last || 3
    end

    return if name_abbreviation.to_s.length.between?(min_val, max_val)

    errors.add(:name_abbreviation, "has to be #{min_val} to #{max_val} characters long")
  end

  def mail_checker
    MailChecker.valid?(email) || errors.add(
      :email, 'from throwable email providers not accepted'
    )
  end

  def name
    "#{first_name} #{last_name}"
  end

  def initials
    name_abbreviation
  end

  def restore_counters_data
    samples_number = samples_created.pluck(:short_label).map do |l|
      l.split('-').map(&:to_i)
    end.flatten.max || 0

    reactions_number = reactions.pluck(:name).map do |l|
      l.split('#').last.to_i
    end.max || 0

    self.counters = {
      samples: samples_number,
      reactions: reactions_number,
      wellplates: wellplates.count + wellplates.deleted.count,
    }

    save!
  end

  # The element models for which the counters that can be incremented
  COUNTER_KEYS = %w[
    samples reactions wellplates celllines device_descriptions research_plans sequence_based_macromolecule_samples
  ].freeze

  # Increment a counter for a given key
  #   - samples, reactions, wellplates, celllines, device_descriptions
  #   - or a Generic Element
  # The counter is use to generate short labels as the first counter part of the label (ex the 5 in `JD-5-2`)
  # @param [String] key The key of the counter to increment
  # @return [String] The new integer value of the counter as String
  def increment_counter(key)
    return if counters[key].blank? && !key.in?(COUNTER_KEYS)

    counters[key] = counters[key].to_i.next
    save!
    counters[key]
  end

  def profile
    super || self.class.transaction do
      # Serialize lazy creation and recheck misses cached before another request
      # created the profile. Lock a separate instance to preserve unsaved user changes.
      self.class.lock.find(id)
      reload_profile || create_profile
    end
  end

  has_many :users_groups, dependent: :destroy
  has_many :groups, through: :users_groups

  def group_ids
    groups.pluck(:id)
  end

  def group_collections
    Collection.where('user_id = ? AND is_locked = ?', group_ids, false)
  end

  def all_collections
    Collection.where('user_id IN (?) ', [id] + group_ids)
  end

  def current_affiliations
    Affiliation.joins(
      'INNER JOIN user_affiliations ua ON ua.affiliation_id = affiliations.id',
    ).where(
      '(ua.user_id = ?) and (ua.deleted_at ISNULL) and (ua.to ISNULL or ua.to > ?)',
      id, Time.zone.now
    ).order('ua.from DESC')
  end

  def is_templates_moderator
    profile&.data&.fetch('is_templates_moderator', false)
  end

  def affiliation_moderator
    profile&.data&.fetch('affiliation_moderator', false)
  end

  def molecule_editor
    profile&.data&.fetch('molecule_editor', false)
  end

  def generic_admin
    profile&.data&.fetch('generic_admin', {})
  end

  def converter_admin
    profile&.data&.fetch('converter_admin', false)
  end

  def global_text_template_editor
    profile&.data&.fetch('global_text_template_editor', false)
  end

  def matrix_check_by_name(name)
    mx = Matrice.find_by(name: name)
    return false if mx.nil?

    matrix_check(mx.id)
  end

  def matrix_check(id)
    pins = matrix.to_s(2)
    return false if pins.nil? || id > pins.length

    (pins && pins.reverse[id]) == '1'
  end

  def update_matrix
    check_sql = ApplicationRecord.send(:sanitize_sql_array,
                                       ["SELECT to_regproc('generate_users_matrix') IS NOT null as rs"])
    result = ApplicationRecord.connection.exec_query(check_sql)

    if result.presence&.first&.fetch('rs', false)
      sql = ApplicationRecord.send(:sanitize_sql_array, ['select generate_users_matrix(array[?])', id])
      ApplicationRecord.connection.exec_query(sql)
    end
  rescue StandardError
    log_error 'Error on update_matrix'
  end

  def remove_from_matrices
    Matrice.where('include_ids @> ARRAY[?]', [id]).find_each do |ma|
      ma.update_columns(include_ids: ma.include_ids -= [id])
    end
    Matrice.where('exclude_ids @> ARRAY[?]', [id]).find_each do |ma|
      ma.update_columns(exclude_ids: ma.exclude_ids -= [id])
    end
  end

  def self.gen_matrix(user_ids = nil)
    check_sql = ApplicationRecord.send(:sanitize_sql_array,
                                       ["SELECT to_regproc('generate_users_matrix') IS NOT null as rs"])
    result = ApplicationRecord.connection.exec_query(check_sql)
    if result.presence&.first&.fetch('rs', false)
      sql = if user_ids.present?
              ApplicationRecord.send(:sanitize_sql_array, ['select generate_users_matrix(array[?])', user_ids])
            else
              'select generate_users_matrix(null)'
            end
      ApplicationRecord.connection.exec_query(sql)
    end
  rescue StandardError
    log_error 'Error on update_matrix'
  end

  def text_templates
    super.presence || TextTemplate.create_default_text_templates_for_user(id)
  end

  def self.from_omniauth(params)
    user = find_by(email: params[:email]&.downcase)
    if user.present?
      providers = user.providers || {}
      providers[params[:provider]] = params[:uid]
      user.providers = providers
      user.save!
    else
      user = User.new(
        email: params[:email]&.downcase,
        first_name: params[:first_name],
        last_name: params[:last_name],
        password: Devise.friendly_token[0, 20],
      )
    end

    if (params[:groups] || []).length&.positive?
      (params[:groups] || []).each do |group|
        name = group.split(':')
        if name.size == 3
          group = Group.find_by(first_name: name[2], last_name: name[1])
          user.groups << group if group.present? && user.groups.exclude?(group)
        end
      end
    end
    user
  end

  def link_omniauth(provider, uid)
    providers = {} if providers.nil?
    providers[provider] = uid
    save!
  end

  def password_required?
    super && provider.blank?
  end

  def extra_rules
    Matrice.extra_rules || {}
  end

  def self.default_admin
    find_by(type: 'Admin', name_abbreviation: 'ADM').presence || where(type: 'Admin').order(:created_at).first
  end

  def self.default_disk_space=(value)
    value = value.to_i
    return true if value == default_disk_space

    find_each do |user|
      user.update(allocated_space: [user.allocated_space, value].max)
    end
    default_admin&.update(allocated_space: value)
  end

  def self.default_disk_space
    return 0 if default_admin.nil?

    default_admin.allocated_space
  end

  private

  # These user collections are locked, i.e., the user is not allowed to:
  # - rename it
  # - move it around in collection tree
  # - add subcollections
  # - delete it

  # Every account type except +Group+ gets one. The "All" collection backs the MyDB element paths,
  # and config/routes.rb routes a +Group+ session to the command-and-control view for `/`, `/group`,
  # `/mydb` and `/mydb/*any`, so a group can never use one. This is deliberately narrower than
  # +create_chemotion_public_collection+'s Person-only guard: +Admin+ subclasses +User+, not
  # +Person+, and admins do hold and use an "All" collection — the element and import paths
  # dereference it without a nil check.
  def create_all_collection
    return if type == 'Group'

    Collection.create(user: self, label: 'All', position: 0, is_locked: true)
  end

  def create_chemotion_public_collection
    return unless type == 'Person'

    Collection.create(user: self, label: 'chemotion-repository.net', position: 1, is_locked: true)
  end

  def set_account_active
    self.account_active = ENV['DEVISE_NEW_ACCOUNT_INACTIVE'].presence != 'true'
  end

  def send_welcome_email
    WelcomeMailer.delay.mail_welcome_message(id)
  end

  def set_default_avail_space
    self.allocated_space = User.default_disk_space
    save!
  end

  def delete_data
    # TODO: logic to check if user can be really destroy or which data can be deleted
    count = samples.count
    # + self.reactions.count
    # + self.wellplates.count
    # + self.screens.count
    # + self.research_plans.count
    update_columns(email: "#{id}_#{name_abbreviation}@deleted")
    update_columns(name_abbreviation: nil) if count.zero?
    update_columns(providers: nil)
  end

  def user_ids
    [id]
  end

  # otp_secret raises OpenSSL::Cipher::CipherError if OTP_SECRET_KEY has changed
  # since the stored secret was encrypted (e.g. a key rotation on redeploy) -
  # attr_encrypted's setter also re-decrypts the old value internally to check
  # for dirtiness, so a merely-rescued read is not enough. Wipe the
  # now-undecryptable ciphertext so the user can simply re-enroll instead of
  # hitting a 500 on the enable-2FA request. otp_required_for_login is also
  # cleared: with no secret left to validate against, leaving it set would
  # lock the user out of login (and thus out of every self-service 2FA
  # endpoint, which all require an authenticated current_user) until an
  # admin intervenes. generate_qr_code's re-enrollment flow re-enables it
  # once the user verifies a freshly generated secret.
  def discard_undecryptable_otp_secret!
    otp_secret
  rescue OpenSSL::Cipher::CipherError
    # rubocop:disable Rails/SkipsModelValidations
    update_columns(encrypted_otp_secret: nil, encrypted_otp_secret_iv: nil, encrypted_otp_secret_salt: nil,
                   otp_required_for_login: false)
    # rubocop:enable Rails/SkipsModelValidations
    instance_variable_set(:@otp_secret, nil)
    # two-factor sign in is now off: end the login tokens, as for any 2FA change
    invalidate_login_tokens!
  end
  public :discard_undecryptable_otp_secret!
end

class Person < User
  has_many :users_groups, dependent: :destroy, foreign_key: :user_id
  has_many :groups, through: :users_groups

  has_many :users_admins, dependent: :destroy, foreign_key: :admin_id
  has_many :administrated_accounts, through: :users_admins, source: :user

  # Must run before the `users_admins, dependent: :destroy` cascade above wipes
  # `administrated_accounts`, or this would find nothing to check.
  before_destroy :prevent_destroying_sole_group_admin, prepend: true

  private

  def prevent_destroying_sole_group_admin
    administrated_group_ids = administrated_accounts.where(type: 'Group').select(:id)
    orphaned = Group.where(id: administrated_group_ids).includes(:admins).select { |g| g.sole_admin?(id) }
    return if orphaned.empty?

    errors.add(:base, "cannot be deleted while the sole admin of: #{orphaned.map(&:name).join(', ')}")
    throw(:abort)
  end
end

class Group < User
  has_many :users_groups, dependent: :destroy
  has_many :users, class_name: 'User', through: :users_groups

  has_many :users_admins, dependent: :destroy, foreign_key: :user_id
  has_many :admins, through: :users_admins, source: :admin # ,  foreign_key:    association_foreign_key: :admin_id
  around_save :update_allocated_space
  before_destroy :remove_from_matrices

  def administrated_by?(user)
    users_admins.where(admin: user).present?
  end

  # Single source of truth for "removing this admin would leave the group with none" —
  # used by GroupPolicy#last_admin? and by every path that can revoke an admin relationship.
  def sole_admin?(person_id)
    admins.one? && admins.first.id == person_id
  end

  private

  def user_ids
    # Override method to return an array of user IDs in the group
    users.ids
  end

  def update_allocated_space
    return yield unless allocated_space_changed?

    yield
    users.each do |user|
      next if user.allocated_space >= allocated_space

      user.update(allocated_space: allocated_space)
    end
  end
end

class DeviceDeprecated < User
end

# rubocop: enable Metrics/ClassLength, Metrics/CyclomaticComplexity
# rubocop: enable Metrics/AbcSize
# rubocop: enable Metrics/PerceivedComplexity
