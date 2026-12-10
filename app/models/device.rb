# frozen_string_literal: true

# == Schema Information
#
# Table name: devices
#
#  id                                :bigint           not null, primary key
#  name                              :string
#  name_abbreviation                 :string
#  first_name                        :string
#  last_name                         :string
#  email                             :string
#  serial_number                     :string
#  verification_status               :string           default("none")
#  account_active                    :boolean          default(FALSE)
#  visibility                        :boolean          default(FALSE)
#  deleted_at                        :datetime
#  created_at                        :datetime         not null
#  updated_at                        :datetime         not null
#  datacollector_method              :string
#  datacollector_dir                 :string
#  datacollector_host                :string
#  datacollector_user                :string
#  datacollector_authentication      :string
#  datacollector_number_of_files     :string
#  datacollector_key_name            :string
#  datacollector_user_level_selected :boolean          default(FALSE)
#  novnc_token                       :string
#  novnc_target                      :string
#  novnc_password                    :string
#
# Indexes
#
#  index_devices_on_deleted_at         (deleted_at)
#  index_devices_on_email              (email) UNIQUE
#  index_devices_on_name_abbreviation  (name_abbreviation) UNIQUE WHERE (name_abbreviation IS NOT NULL)
#
class Device < ApplicationRecord
  attr_accessor :datacollector_fields

  include Encryptor

  DATACOLLECTOR_ATTRIBUTES_TO_CHECK = %w[
    datacollector_method datacollector_user datacollector_host
    datacollector_key_name datacollector_dir
  ].freeze

  DATACOLLECTOR_SFTP_ATTRIBUTES = %w[
    datacollector_method datacollector_dir datacollector_user datacollector_host
  ].freeze

  acts_as_paranoid

  has_many :users_devices, dependent: :destroy
  has_many :users, through: :users_devices
  has_many :people, through: :users_devices, source: :user, class_name: 'Person'
  has_many :groups, through: :users_devices, source: :user, class_name: 'Group'

  has_one :device_metadata, dependent: :destroy
  has_many :device_descriptions, dependent: :nullify

  validates :name, presence: true
  with_options if: :will_save_change_to_name_abbreviation? do
    validates :name_abbreviation, uniqueness: { case_sensitive: false, allow_nil: true, message: :in_use }
    # on create, name_abbreviation_length already reports a missing abbreviation
    validates :name_abbreviation, presence: true, on: :update
  end
  validate :name_abbreviation_reserved_list, on: :create
  validate :name_abbreviation_length, on: :create
  validate :name_abbreviation_format, on: :create
  validate :mail_checker
  validates :email, uniqueness: { message: 'already exists' }, allow_blank: true

  with_options unless: :datacollector_values_present? do
    validate :datacollector_check_basics
    validate :datacollector_check_sftp
    validate :datacollector_check_keyfile
    validate :datacollector_check_local_path
    validate :datacollector_check_sftp_keyfile_path
  end

  before_save :encrypt_novnc_password
  before_save :normalize_email

  scope :by_user_ids, ->(ids) { joins(:users_devices).merge(UsersDevice.by_user_ids(ids)) }
  scope :by_name, ->(query) { where('LOWER(name) ILIKE ?', "%#{sanitize_sql_like(query.downcase)}%") }
  scope :by_email, ->(query) { where('LOWER(email) ILIKE ?', sanitize_sql_like(query.downcase.strip)) }

  # Release the unique name_abbreviation and email on (soft-)delete so they can be reused.
  # Folding this into paranoia's destroy attributes clears the fields in the same UPDATE
  # that sets deleted_at, rather than issuing a second write from a before_destroy callback.
  def paranoia_destroy_attributes
    super.merge(email: nil, name_abbreviation: nil)
  end

  def name_abbreviation_reserved_list
    return unless name_abbreviation.in?(AppConfig.get('user_props.name_abbreviation.reserved_list'))

    errors.add(:name_abbreviation, :reserved)
  end

  def name_abbreviation_format

    return if name_abbreviation&.match?(AppConfig.get('user_props.name_abbreviation.format'))

    errors.add(:name_abbreviation, AppConfig.get('user_props.name_abbreviation.format_error_message'))
  end

  def name_abbreviation_length
    min_val = AppConfig.get('user_props.name_abbreviation.minimum_length_for_device')
    max_val = AppConfig.get('user_props.name_abbreviation.maximum_length_for_device')

    return if name_abbreviation.to_s.length.between?(min_val, max_val)

    errors.add(:name_abbreviation, :wrong_length, min: min_val, max: max_val)
  end

  def mail_checker
    return true if email.blank?

    MailChecker.valid?(email) || errors.add(
      :email, 'from throwable email providers not accepted'
    )
  end

  def datacollector_values_present?
    attributes.slice(*self.class::DATACOLLECTOR_ATTRIBUTES_TO_CHECK).values.none?(&:present?)
  end

  def datacollector_sftp_values_present?
    attributes.slice(*self.class::DATACOLLECTOR_SFTP_ATTRIBUTES).values.all?(&:present?)
  end

  def datacollector_check_basics
    errors.add(:datacollector_method, :blank) if datacollector_method.blank?
    errors.add(:datacollector_dir, :blank) if datacollector_dir.blank?
  end

  def datacollector_check_sftp
    return unless datacollector_method.present? && datacollector_method.end_with?('sftp')

    errors.add(:datacollector_user, :blank) if datacollector_user.blank?
    errors.add(:datacollector_host, :blank) if datacollector_host.blank?
  end

  def datacollector_check_keyfile
    return unless datacollector_authentication == 'keyfile' && datacollector_key_name.blank?

    errors.add(:datacollector_key_name, :blank)
  end

  def datacollector_pathname
    return if datacollector_dir.blank?

    Pathname.new(datacollector_dir)
  end

  def datacollector_localpath_config
    return unless datacollector_pathname.directory?

    # Allowlist entries may be relative: resolve them against Rails.root before comparing them with
    # the absolute realpath of the device directory.
    realpath = datacollector_pathname.realpath.to_path
    localpath =
      Array(AppConfig.get('datacollectors.localcollectors'))
      .map { |e| File.expand_path(e[:path], Rails.root) }
      .find { |path| realpath.start_with?(path) }

    return if localpath.nil?

    realpath.sub(localpath, '')
  end

  def datacollector_key_dir_path
    return if datacollector_key_name.blank?

    keydir = AppConfig.get('datacollectors.keydir')
    return if keydir.blank?

    if keydir&.start_with?('/')
      Pathname.new(keydir).join(datacollector_key_name)
    else
      Rails.root.join(keydir, datacollector_key_name)
    end
  end

  def datacollector_check_local_path
    return if datacollector_method.blank? || datacollector_dir.blank?
    return unless datacollector_method.end_with?('local')

    if datacollector_pathname.directory? && datacollector_localpath_config.nil?
      errors.add(:datacollector_dir, :whitelist)
    elsif !datacollector_pathname.directory?
      errors.add(:datacollector_dir, :invalid)
    end
  end

  def datacollector_check_sftp_keyfile_path
    return unless datacollector_sftp_values_present?
    return unless datacollector_method.end_with?('sftp') && datacollector_authentication == 'keyfile'
    # a missing key name is already reported by datacollector_check_keyfile
    return if datacollector_key_name.blank?
    return if datacollector_key_dir_path&.file?

    errors.add(:datacollector_key_name, :not_found)
  end

  def initials
    name_abbreviation
  end

  def decrypted_novnc_password
    return if novnc_password.blank?

    decrypt_value(novnc_password)
  end

  def encrypt_novnc_password
    password = novnc_password.blank? ? '' : encrypt_value(novnc_password)
    self.novnc_password = password
  end

  def normalize_email
    self.email = nil if email.blank?
  end

  def info
    "Device ID: #{id}, Name: #{name}"
  end
end
