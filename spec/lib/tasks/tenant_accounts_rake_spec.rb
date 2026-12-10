# frozen_string_literal: true

require 'rails_helper'
require 'rake'

# rubocop:disable RSpec/BeforeAfterAll
# rubocop:disable RSpec/DescribeClass
describe 'tenant:seed_accounts' do
  before(:all) do
    Rake.application.rake_require('tenant')
    Rake::Task.define_task(:environment)
  end

  let(:task) { Rake::Task['tenant:seed_accounts'] }
  let(:two_admins_and_a_user) do
    [
      { 'email' => 'admin.one@example.org', 'role' => 'admin', 'password' => 'firstSecret123',
        'first_name' => 'First', 'last_name' => 'Admin' },
      { 'email' => 'admin.two@example.org', 'role' => 'admin', 'password' => 'secondSecret123',
        'first_name' => 'Second', 'last_name' => 'Admin' },
      { 'email' => 'lab@example.org', 'role' => 'person', 'password' => 'thirdSecret123',
        'first_name' => 'Lab', 'last_name' => 'Account' },
    ]
  end

  before { task.reenable }

  # The document arrives on stdin: the passwords in it must never reach argv, the process list or
  # the shell history.
  def invoke_with(document)
    original_stdin = $stdin
    original_stdout = $stdout
    $stdin = StringIO.new(document.is_a?(String) ? document : YAML.dump(document))
    $stdout = StringIO.new
    task.invoke
    $stdout.string
  ensure
    $stdin = original_stdin
    $stdout = original_stdout
  end

  context 'with an empty or malformed document' do
    it 'aborts on empty input without creating anybody' do
      expect { invoke_with('') }.to raise_error(SystemExit)
      expect(User.count).to eq(0)
    end

    it 'aborts when an entry has no password' do
      expect { invoke_with([{ 'email' => 'x@example.org', 'role' => 'admin' }]) }.to raise_error(SystemExit)
      expect(User.count).to eq(0)
    end
  end

  context 'with two admins and one regular user' do
    it 'creates all three with the requested types' do
      invoke_with(two_admins_and_a_user)

      expect(Admin.pluck(:email)).to contain_exactly('admin.one@example.org', 'admin.two@example.org')
      expect(User.where(type: 'Person').pluck(:email)).to eq(['lab@example.org'])
    end

    it 'makes every account usable right away' do
      invoke_with(two_admins_and_a_user)

      User.find_each do |user|
        expect(user.account_active).to be(true), "#{user.email} is not active"
        expect(user.confirmed_at).not_to be_nil, "#{user.email} is not confirmed"
      end
    end

    it 'sets the given passwords' do
      invoke_with(two_admins_and_a_user)

      expect(User.find_by(email: 'admin.one@example.org').valid_password?('firstSecret123')).to be true
      expect(User.find_by(email: 'lab@example.org').valid_password?('thirdSecret123')).to be true
    end

    it 'gives everyone a distinct abbreviation within the allowed length' do
      invoke_with(two_admins_and_a_user)

      abbreviations = User.pluck(:name_abbreviation)
      expect(abbreviations.uniq.length).to eq(3)
      abbreviations.each { |abbr| expect(abbr.length).to be_between(2, 3) }
    end

    it 'skips an abbreviation on the reserved list of the configuration' do
      allow(AppConfig).to receive(:get).and_call_original
      allow(AppConfig).to receive(:get).with('user_props.name_abbreviation.reserved_list').and_return(%w[LAB LA])

      invoke_with(two_admins_and_a_user)

      expect(User.find_by(email: 'lab@example.org').name_abbreviation).not_to be_in(%w[LAB LA])
    end

    it 'never prints a password' do
      output = invoke_with(two_admins_and_a_user)

      %w[firstSecret123 secondSecret123 thirdSecret123].each do |secret|
        expect(output).not_to include(secret)
      end
    end
  end

  context 'when run a second time' do
    before { invoke_with(two_admins_and_a_user) }

    it 'changes nothing and says so' do
      task.reenable
      before_state = User.order(:id).pluck(:email, :type, :name_abbreviation, :encrypted_password)

      output = invoke_with(two_admins_and_a_user)

      expect(User.order(:id).pluck(:email, :type, :name_abbreviation, :encrypted_password)).to eq(before_state)
      expect(output).to include('unchanged')
    end
  end

  context 'with the migration-seeded default admin present' do
    let!(:default_admin) do
      User.create!(email: 'eln-admin@kit.edu', first_name: 'ELN', last_name: 'Admin',
                   password: 'PleaseChangeYourPassword', name_abbreviation: 'ADM', type: 'Admin')
          .tap { |admin| admin.update!(account_active: true, confirmed_at: DateTime.now) }
    end

    it 'disables it and rotates its password once a real admin exists' do
      invoke_with(two_admins_and_a_user)
      default_admin.reload

      expect(default_admin.account_active).to be(false)
      expect(default_admin.valid_password?('PleaseChangeYourPassword')).to be false
    end

    it 'frees the ADM abbreviation for the first admin' do
      invoke_with(two_admins_and_a_user)

      expect(default_admin.reload.name_abbreviation).not_to eq('ADM')
      expect(User.find_by(email: 'admin.one@example.org').name_abbreviation).to eq('ADM')
    end

    # Regression: ADM is handed over even when the entry declares it; otherwise a fresh database fails
    # the seed on the uniqueness check.
    it 'hands ADM over even when the entry declares it' do
      declaring = [{ 'email' => 'admin.one@example.org', 'role' => 'admin', 'password' => 'firstSecret123',
                     'abbreviation' => 'ADM' }]

      invoke_with(declaring)

      expect(User.find_by(email: 'admin.one@example.org')&.name_abbreviation).to eq('ADM')
      expect(default_admin.reload.name_abbreviation).not_to eq('ADM')
    end

    it 'hands over whatever abbreviation the migration admin currently holds' do
      default_admin.update_column(:name_abbreviation, 'XAD') # rubocop:disable Rails/SkipsModelValidations
      declaring = [{ 'email' => 'admin.one@example.org', 'role' => 'admin', 'password' => 'firstSecret123',
                     'abbreviation' => 'XAD' }]

      invoke_with(declaring)

      expect(User.find_by(email: 'admin.one@example.org')&.name_abbreviation).to eq('XAD')
      expect(default_admin.reload.name_abbreviation).not_to eq('XAD')
    end

    it 'leaves it alone when the document brings no admin at all' do
      invoke_with([{ 'email' => 'lab@example.org', 'role' => 'person', 'password' => 'thirdSecret123' }])

      expect(default_admin.reload.account_active).to be(true)
    end
  end

  context 'when an abbreviation is requested explicitly' do
    it 'uses it' do
      invoke_with([{ 'email' => 'lab@example.org', 'role' => 'person',
                     'password' => 'thirdSecret123', 'abbreviation' => 'LAB' }])

      expect(User.find_by(email: 'lab@example.org').name_abbreviation).to eq('LAB')
    end
  end

  # The caller must not have to read an exit code and guess. Partial success is
  # the normal case once a list gets long enough.
  describe 'the machine-readable summary' do
    def summary_from(output)
      line = output.lines.find { |l| l.start_with?('tenant:seed_accounts-result:') }
      JSON.parse(line.split('tenant:seed_accounts-result:', 2).last.strip)
    end

    it 'names what was created and what already existed' do
      invoke_with(two_admins_and_a_user)
      task.reenable
      summary = summary_from(invoke_with(two_admins_and_a_user))

      expect(summary['created']).to be_empty
      expect(summary['unchanged'])
        .to contain_exactly('admin.one@example.org', 'admin.two@example.org', 'lab@example.org')
    end

    it 'keeps going after a bad entry, reports it and exits non-zero' do
      broken = two_admins_and_a_user + [{ 'email' => 'not-an-email', 'role' => 'person',
                                          'password' => 'x', 'abbreviation' => '!!' }]

      expect { invoke_with(broken) }.to raise_error(SystemExit)
      expect(Admin.count).to eq(2)
      expect(User.find_by(email: 'lab@example.org')).not_to be_nil
    end
  end
end
# rubocop:enable RSpec/DescribeClass
# rubocop:enable RSpec/BeforeAfterAll
