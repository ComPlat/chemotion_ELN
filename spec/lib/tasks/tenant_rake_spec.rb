# frozen_string_literal: true

require 'rails_helper'
require 'rake'

# rubocop:disable RSpec/BeforeAfterAll
# rubocop:disable RSpec/DescribeClass
describe 'tenant:seed_admin' do
  before(:all) do
    Rake.application.rake_require('tenant') # path relative to lib/tasks (omit .rake)
    Rake::Task.define_task(:environment)
  end

  let(:task) { Rake::Task['tenant:seed_admin'] }

  around do |example|
    keys = %w[EMAIL NAME_ABBR FIRST_NAME LAST_NAME PASSWORD KEEP_DEFAULT_ADMIN DEFAULT_ADMIN_EMAIL]
    saved = keys.index_with { |key| ENV.fetch(key, nil) }
    keys.each { |key| ENV.delete(key) }
    example.run
  ensure
    saved.each { |key, value| value.nil? ? ENV.delete(key) : ENV[key] = value }
  end

  before { task.reenable }

  def invoke_capturing_stdout
    original_stdout = $stdout
    $stdout = StringIO.new
    task.invoke
    $stdout.string
  ensure
    $stdout = original_stdout
  end

  context 'when EMAIL is missing' do
    it 'aborts without creating an admin' do
      expect { invoke_capturing_stdout }.to raise_error(SystemExit)
      expect(Admin.count).to eq(0)
    end
  end

  context 'when PASSWORD is missing' do
    before { ENV['EMAIL'] = 'ops@example.com' }

    it 'aborts with a PASSWORD message and creates no admin' do
      hint = /PASSWORD is required \(e\.g\. rake tenant:seed_admin EMAIL=admin@example\.com PASSWORD=/
      expect { task.invoke }.to raise_error(SystemExit).and output(hint).to_stderr
      expect(Admin.count).to eq(0)
    end
  end

  context 'when no admin exists yet' do
    before do
      ENV['EMAIL'] = 'ops@example.com'
      ENV['PASSWORD'] = 'SuperSecretPassw0rd'
    end

    it 'records a tenant.admin_seeded audit event with the system actor' do
      expect { invoke_capturing_stdout }
        .to change { AuditEvent.where(action: 'tenant.admin_seeded').count }.by(1)

      event = AuditEvent.order(:id).last
      admin = User.find_by(type: 'Admin')
      expect(event).to have_attributes(actor_type: 'system', actor_id: nil,
                                       subject_type: 'Admin', subject_id: admin.id)
      expect(event.metadata['email']).to eq('ops@example.com')
    end

    it 'creates an active, confirmed Admin with the given email and defaults' do
      expect { invoke_capturing_stdout }.to change(Admin, :count).from(0).to(1)

      admin = User.find_by(type: 'Admin')
      expect(admin).to have_attributes(
        email: 'ops@example.com',
        name_abbreviation: 'ADM',
        first_name: 'ELN',
        last_name: 'Admin',
        account_active: true,
      )
      expect(admin.confirmed_at).to be_present
    end

    it 'uses the provided PASSWORD without printing it' do
      output = invoke_capturing_stdout

      admin = User.find_by(type: 'Admin')
      expect(admin.valid_password?('SuperSecretPassw0rd')).to be true
      expect(output).not_to include('SuperSecretPassw0rd')
    end

    it 'honors NAME_ABBR, FIRST_NAME and LAST_NAME' do
      ENV['NAME_ABBR'] = 'OPS'
      ENV['FIRST_NAME'] = 'Ops'
      ENV['LAST_NAME'] = 'Team'

      invoke_capturing_stdout

      admin = User.find_by(type: 'Admin')
      expect(admin.name_abbreviation).to eq('OPS')
      expect(admin.first_name).to eq('Ops')
      expect(admin.last_name).to eq('Team')
    end
  end

  context 'when an admin already exists' do
    let!(:existing_admin) { create(:admin) }

    before { ENV['EMAIL'] = 'ops@example.com' }

    it 'does not create another admin and reports the existing one' do
      output = nil
      expect { output = invoke_capturing_stdout }.not_to(change(Admin, :count))
      expect(output).to include(existing_admin.email)
    end
  end

  # Migration 20180925165000 creates eln-admin@kit.edu; that Admin does not count as "an admin already exists".
  context 'when only the migration default admin exists' do
    let!(:default_admin) do
      User.create!(
        email: 'eln-admin@kit.edu', first_name: 'ELN', last_name: 'Admin',
        password: 'PleaseChangeYourPassword', name_abbreviation: 'ADM', type: 'Admin'
      ).tap { |u| u.update!(account_active: true) }
    end

    before do
      ENV['EMAIL'] = 'ops@example.com'
      ENV['PASSWORD'] = 'SuperSecretPassw0rd'
    end

    it 'aborts without PASSWORD, creates nothing and leaves the default admin unchanged', :aggregate_failures do
      ENV.delete('PASSWORD')

      expect { invoke_capturing_stdout }.to raise_error(SystemExit)
      expect(Admin.where.not(email: 'eln-admin@kit.edu').count).to eq(0)
      default_admin.reload
      expect(default_admin.account_active).to be true
      expect(default_admin.name_abbreviation).to eq('ADM')
    end

    it 'still creates the real tenant admin' do
      expect { invoke_capturing_stdout }
        .to change { Admin.where.not(email: 'eln-admin@kit.edu').count }.from(0).to(1)
    end

    it 'deactivates the default admin so it can no longer authenticate' do
      invoke_capturing_stdout

      default_admin.reload
      expect(default_admin.account_active).to be false
      expect(default_admin.active_for_authentication?).to be false
    end

    it 'replaces the default admin password' do
      invoke_capturing_stdout

      expect(default_admin.reload.valid_password?('PleaseChangeYourPassword')).to be false
    end

    it 'never prints the rotated password' do
      output = invoke_capturing_stdout

      expect(output).to include('eln-admin@kit.edu')
      expect(output).to match(/disabled|deactivat/i)
      expect(output).not_to include('PleaseChangeYourPassword')
    end

    it 'records an audit event for the disabled default admin' do
      expect { invoke_capturing_stdout }
        .to change { AuditEvent.where(action: 'tenant.default_admin_disabled').count }.by(1)
    end

    it 'leaves the default admin alone when KEEP_DEFAULT_ADMIN is set' do
      ENV['KEEP_DEFAULT_ADMIN'] = 'true'
      # The default still holds ADM, so the new admin needs its own abbreviation.
      ENV['NAME_ABBR'] = 'OPS'

      invoke_capturing_stdout

      expect(default_admin.reload.account_active).to be true
    end
  end

  describe 'tenant:harden_default_admin' do
    let(:harden) { Rake::Task['tenant:harden_default_admin'] }

    before { harden.reenable }

    def invoke_harden
      original_stdout = $stdout
      $stdout = StringIO.new
      harden.invoke
      $stdout.string
    ensure
      $stdout = original_stdout
    end

    context 'with the default admin and another active admin present' do
      let!(:default_admin) do
        User.create!(
          email: 'eln-admin@kit.edu', first_name: 'ELN', last_name: 'Admin',
          password: 'PleaseChangeYourPassword', name_abbreviation: 'ADM', type: 'Admin'
        ).tap { |u| u.update!(account_active: true) }
      end

      before { create(:admin, account_active: true) }

      it 'disables the default admin' do
        invoke_harden

        expect(default_admin.reload.account_active).to be false
        expect(default_admin.valid_password?('PleaseChangeYourPassword')).to be false
      end

      it 'is idempotent — a second run reports no change' do
        invoke_harden
        harden.reenable

        expect { invoke_harden }
          .not_to(change { AuditEvent.where(action: 'tenant.default_admin_disabled').count })
      end
    end

    # Refusing here is the whole safety property: disabling the only admin would
    # lock the operator out of the tenant with no way back in through the UI.
    context 'when the default admin is the only admin' do
      let!(:default_admin) do
        User.create!(
          email: 'eln-admin@kit.edu', first_name: 'ELN', last_name: 'Admin',
          password: 'PleaseChangeYourPassword', name_abbreviation: 'ADM', type: 'Admin'
        ).tap { |u| u.update!(account_active: true) }
      end

      it 'refuses and leaves the account usable' do
        output = invoke_harden

        expect(default_admin.reload.account_active).to be true
        expect(output).to match(/only admin|refus/i)
      end
    end

    context 'when there is no default admin' do
      before { create(:admin, account_active: true) }

      it 'reports nothing to do' do
        output = invoke_harden

        expect(output).to match(/not present|nothing/i)
      end
    end
  end
end
# rubocop:enable RSpec/BeforeAfterAll
# rubocop:enable RSpec/DescribeClass
