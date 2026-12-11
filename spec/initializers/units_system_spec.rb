# frozen_string_literal: true

require 'rails_helper'
require 'open3'

# Regression: units_system.json must be written at boot even without eager_load, when nothing has
# required 'labimotion/utils/units' yet. The boot needs a process of its own.
RSpec.describe 'config/initializers/units_system.rb' do # rubocop:disable RSpec/DescribeClass
  # bundle exec execs rails, so wait.pid is the boot process itself.
  def run_boot(env, script, timeout: 120)
    Open3.popen3(env, 'bundle', 'exec', 'rails', 'runner', script, chdir: Rails.root.to_s) do |stdin, out, err, wait|
      stdin.close
      readers = [out, err].map { |io| Thread.new { io.read } }
      unless wait.join(timeout)
        Process.kill('KILL', wait.pid)
        raise "boot did not finish within #{timeout}s"
      end
      [*readers.map(&:value), wait.value]
    end
  end

  let(:json_path) { Rails.public_path.join('units_system/units_system.json') }

  it 'writes units_system.json with the labimotion unit fields on a boot without eager_load', :aggregate_failures do
    FileUtils.rm_f(json_path)

    _out, err, status = run_boot({ 'RAILS_ENV' => 'test' }, 'exit(0)')

    expect(status).to be_success, err.lines.last(5).join
    expect(File).to exist(json_path)
    expect(JSON.parse(File.read(json_path))['fields']).to be_present
  end
end
