# frozen_string_literal: true

# A module, not bare methods, so the rake file does not add methods to Object.
module TenantAdminTasks
  # Migration 20180925165000 (InsertAdministratorAccount) creates this account on
  # every new database with a fixed password. It uses its own inline User class,
  # so none of the app model's callbacks run for it: it owns no collections and
  # is never confirmed. A new instance gets its own admin from tenant:seed_admin.
  MIGRATION_ADMIN_EMAIL = 'eln-admin@kit.edu'
  MIGRATION_ADMIN_PASSWORD = 'PleaseChangeYourPassword'
  ACCOUNT_REQUIRED_KEYS = %w[email password].freeze
  ACCOUNT_ROLES = %w[admin person].freeze

  module_function

  def migration_admin_email
    ENV['DEFAULT_ADMIN_EMAIL'].presence || MIGRATION_ADMIN_EMAIL
  end

  def migration_admin
    Admin.find_by(email: migration_admin_email)
  end

  # Admins that are not the seeded default — the ones an operator actually owns.
  def real_admins(default_admin)
    Admin.where.not(id: default_admin&.id).order(:id)
  end

  def other_active_admins(default_admin)
    real_admins(default_admin).where(account_active: true)
  end

  def needs_hardening?(admin)
    return false if admin.nil?

    admin.account_active? || admin.valid_password?(MIGRATION_ADMIN_PASSWORD)
  end

  # The seeded default holds the unique "ADM" abbreviation; give it a free one so the real admin can take it.
  # Without `avoid` the search may return the account's own value and the handover becomes a no-op.
  def free_abbreviation(current, avoid: nil)
    candidates = %w[XAD XDA ZAD] + Array.new(20) { "X#{SecureRandom.alphanumeric(2).upcase}" }
    candidates.find do |candidate|
      next false if candidate == avoid || candidate == current.name_abbreviation

      User.where(name_abbreviation: candidate).where.not(id: current.id).none?
    end
  end

  # The new password is deliberately never printed: nothing should sign in as this account again.
  def harden!(admin)
    replacement = SecureRandom.alphanumeric(48)
    admin.password = replacement
    admin.password_confirmation = replacement
    admin.account_active = false
    freed = free_abbreviation(admin)
    admin.name_abbreviation = freed if freed
    admin.save!
    AuditEvent.record(action: 'tenant.default_admin_disabled', actor: :system, subject: admin,
                      meta: { email: admin.email })
  end

  def harden_if_safe!(admin)
    return if admin.nil?

    unless needs_hardening?(admin)
      puts "  - #{admin.email} already disabled - no changes made."
      return
    end

    # The safety property of this whole task: disabling the only admin would
    # lock the operator out of the tenant with no way back in through the UI.
    if other_active_admins(admin).none?
      puts "  - #{admin.email} left untouched: refusing, it is the only active admin."
      return
    end

    harden!(admin)
    puts "  - #{admin.email} disabled and its password rotated."
  end

  # --- several accounts at once (tenant:seed_accounts) -----------------------

  # Reads the account document from stdin. Passwords travel this way and only
  # this way: argv, the process list and the shell history never see them.
  def read_account_document(io) # rubocop:disable Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity
    parsed = YAML.safe_load(io.read.to_s)
    abort 'tenant:seed_accounts: stdin is empty - expected a YAML list of accounts' if parsed.blank?
    abort 'tenant:seed_accounts: expected a YAML LIST of accounts' unless parsed.is_a?(Array)

    parsed.each_with_index do |entry, index|
      abort "tenant:seed_accounts: entry #{index + 1} is not a mapping" unless entry.is_a?(Hash)
      ACCOUNT_REQUIRED_KEYS.each do |key|
        abort "tenant:seed_accounts: entry #{index + 1} (#{entry['email']}) has no #{key}" if entry[key].blank?
      end
      role = entry['role'].presence || 'person'
      abort "tenant:seed_accounts: entry #{index + 1}: unknown role #{role}" unless ACCOUNT_ROLES.include?(role)
    end
    parsed
  end

  # Same source the model validates against (User#name_abbreviation_reserved_list,
  # AppConfig) — reading it here keeps the derived abbreviation and the validation in step.
  def reserved_abbreviations
    Array(AppConfig.get('user_props.name_abbreviation.reserved_list'))
  end

  # Derived from the address so an operator does not have to invent one per account.
  def abbreviation_for(email, taken) # rubocop:disable Metrics/AbcSize, Metrics/CyclomaticComplexity, Metrics/PerceivedComplexity
    local = email.to_s.split('@').first.to_s
    letters = local.gsub(/[^a-zA-Z]/, '').upcase
    initials = local.split(/[._-]+/).filter_map { |part| part[/[a-zA-Z]/]&.upcase }.join

    candidates = [letters[0, 3], letters[0, 2], initials[0, 3], initials[0, 2]]
    candidates += Array.new(30) { "#{letters[0, 1].presence || 'U'}#{SecureRandom.alphanumeric(2).upcase}" }
    candidates.compact_blank.find do |candidate|
      candidate.length.between?(2, 3) && candidate.match?(/\A[a-zA-Z]/) &&
        reserved_abbreviations.exclude?(candidate) &&
        taken.exclude?(candidate) && User.where(name_abbreviation: candidate).none?
    end
  end

  def create_account(entry, taken)
    abbreviation = entry['abbreviation'].presence || abbreviation_for(entry['email'], taken)
    abort "tenant:seed_accounts: no free abbreviation for #{entry['email']}" if abbreviation.blank?

    user = User.create!(
      email: entry['email'],
      first_name: entry['first_name'].presence || 'ELN',
      last_name: entry['last_name'].presence || (entry['role'] == 'admin' ? 'Admin' : 'User'),
      password: entry['password'],
      name_abbreviation: abbreviation,
      type: entry['role'] == 'admin' ? 'Admin' : 'Person',
    )
    user.update!(account_active: true)
    user.update!(confirmed_at: DateTime.now)
    AuditEvent.record(action: 'tenant.account_seeded', actor: :system, subject: user,
                      meta: { email: user.email, role: entry['role'] })
    user
  end
end

# rubocop:disable Metrics/BlockLength
namespace :tenant do
  desc 'Seed the first Admin account and neutralise the seeded default (idempotent). ' \
       'ENV: EMAIL (required), NAME_ABBR (default ADM), FIRST_NAME (default ELN), ' \
       'LAST_NAME (default Admin), PASSWORD (required), ' \
       'KEEP_DEFAULT_ADMIN=true to leave eln-admin@kit.edu alone'
  task seed_admin: :environment do
    default_admin = TenantAdminTasks.migration_admin
    keep_default = ENV['KEEP_DEFAULT_ADMIN'].presence == 'true'
    default_admin_handled = false
    existing_admins = TenantAdminTasks.real_admins(default_admin)

    if existing_admins.exists?
      puts 'tenant:seed_admin: Admin account(s) already present - no changes made.'
      existing_admins.each do |admin|
        puts "  - #{admin.email} (#{admin.name_abbreviation})"
      end
    else
      email = ENV['EMAIL'].presence
      email_hint = 'tenant:seed_admin: EMAIL is required (e.g. rake tenant:seed_admin EMAIL=admin@example.com)'
      abort email_hint if email.nil?

      abbreviation = ENV['NAME_ABBR'].presence || 'ADM'
      if keep_default && default_admin&.name_abbreviation == abbreviation
        abort "tenant:seed_admin: KEEP_DEFAULT_ADMIN is set and #{default_admin.email} already holds " \
              "the abbreviation #{abbreviation}. Pass NAME_ABBR=<other> for the new admin."
      end

      password = ENV['PASSWORD'].presence
      password_hint = 'tenant:seed_admin: PASSWORD is required ' \
                      '(e.g. rake tenant:seed_admin EMAIL=admin@example.com PASSWORD=<password>)'
      abort password_hint if password.nil?

      admin = nil
      # One transaction: the default admin is neutralised first (it holds "ADM"), so a failed
      # replacement rolls back to the old account instead of leaving the tenant without an admin.
      ActiveRecord::Base.transaction do
        TenantAdminTasks.harden!(default_admin) if default_admin && !keep_default

        admin = User.create!(
          email: email,
          first_name: ENV['FIRST_NAME'].presence || 'ELN',
          last_name: ENV['LAST_NAME'].presence || 'Admin',
          password: password,
          name_abbreviation: abbreviation,
          type: 'Admin',
        )
        admin.update!(account_active: true)
        admin.update!(confirmed_at: DateTime.now)
        AuditEvent.record(action: 'tenant.admin_seeded', actor: :system, subject: admin, meta: { email: admin.email })
      end
      default_admin_handled = !keep_default && !default_admin.nil?

      puts '=' * 60
      puts 'tenant:seed_admin: Admin account created'
      puts "  email:        #{admin.email}"
      puts "  abbreviation: #{admin.name_abbreviation}"
      puts '=' * 60
    end

    if keep_default
      puts 'tenant:seed_admin: KEEP_DEFAULT_ADMIN set - seeded default left as is.'
    elsif default_admin_handled
      puts 'tenant:seed_admin: seeded default admin'
      puts "  - #{default_admin.email} disabled and its password rotated."
    else
      puts 'tenant:seed_admin: seeded default admin'
      TenantAdminTasks.harden_if_safe!(default_admin)
    end
  end

  desc 'Seed several accounts at once from a YAML list on stdin (idempotent). ' \
       'Each entry: email, password (both required), role admin|person (default person), ' \
       'first_name, last_name, abbreviation (derived from the address when absent). ' \
       'Neutralises the migration-seeded default admin as soon as a real admin exists.'
  task seed_accounts: :environment do
    entries = TenantAdminTasks.read_account_document($stdin)
    default_admin = TenantAdminTasks.migration_admin
    taken = []
    created_admin = false
    result = { 'created' => [], 'unchanged' => [], 'failed' => {} }

    puts '=' * 60
    entries.each do |entry|
      email = entry['email']
      existing = User.find_by(email: email)
      if existing
        puts "tenant:seed_accounts: #{email} exists (#{existing.type}, #{existing.name_abbreviation}) - unchanged."
        result['unchanged'] << email
        next
      end

      begin
        # The default admin holds "ADM": free it before creating anybody. Compare the WANTED abbreviation,
        # not `blank?`: an entry with `abbreviation: ADM` must free it too, or a fresh database fails on uniqueness.
        wanted = entry['abbreviation'].presence
        if entry['role'] == 'admin' && !created_admin && default_admin &&
           (wanted.nil? || wanted == default_admin.name_abbreviation)
          freed = TenantAdminTasks.free_abbreviation(default_admin, avoid: wanted)
          default_admin.update_column(:name_abbreviation, freed) if freed # rubocop:disable Rails/SkipsModelValidations
          entry = entry.merge('abbreviation' => 'ADM') if wanted.nil? && User.where(name_abbreviation: 'ADM').none?
        end

        user = TenantAdminTasks.create_account(entry, taken)
        taken << user.name_abbreviation
        created_admin ||= user.is_a?(Admin)
        result['created'] << email
        puts "tenant:seed_accounts: created #{email} (#{user.type}, #{user.name_abbreviation})"
      rescue StandardError => e
        # One bad entry must not hide the good ones, and must not pass as
        # success either: the summary below carries it and the task exits 1.
        result['failed'][email] = e.message.lines.first.to_s.strip
        puts "tenant:seed_accounts: FAILED #{email} - #{result['failed'][email]}"
      end
    end
    puts '=' * 60

    # Only once a real admin exists - otherwise disabling the default would
    # lock the operator out (the guard lives in harden_if_safe!).
    if default_admin
      puts 'tenant:seed_accounts: seeded default admin'
      TenantAdminTasks.harden_if_safe!(default_admin)
    end

    # Machine-readable last line: the caller must not have to deduce what
    # happened from an exit code that cannot distinguish "nothing to do" from
    # "three of four worked".
    puts "tenant:seed_accounts-result: #{result.to_json}"
    abort "tenant:seed_accounts: #{result['failed'].size} account(s) failed" unless result['failed'].empty?
  end

  desc 'Disable the migration-seeded default admin and rotate its password (idempotent). ' \
       'Refuses while it is the only active admin. ENV: DEFAULT_ADMIN_EMAIL to override the address.'
  task harden_default_admin: :environment do
    admin = TenantAdminTasks.migration_admin
    puts 'tenant:harden_default_admin:'
    if admin.nil?
      puts "  - #{TenantAdminTasks.migration_admin_email} not present - nothing to do."
    else
      TenantAdminTasks.harden_if_safe!(admin)
    end
  end
end
# rubocop:enable Metrics/BlockLength
