# frozen_string_literal: true

class DummyJob < ApplicationJob
  queue_as :dummy

  def perform(*args)
    # Do something later
    puts "DummyJob: #{args}"
    logger.info "DummyJob: #{args}"
  end
end

RSpec.describe InitCronJobsJob do
  # This spec writes real Delayed::Job cron rows, so it needs the :delayed_job adapter,
  # not the suite's :test default (see config/environments/test.rb).
  around do |example|
    previous_adapter = ActiveJob::Base.queue_adapter
    ActiveJob::Base.queue_adapter = :delayed_job
    example.run
    ActiveJob::Base.queue_adapter = previous_adapter
  end

  # a real key: the schedule is read through AppConfig, which knows only keys from config/app_config.yml.
  # Set under its old environment variable name, CRON_CONFIG_DISK_USAGE, which still applies.
  let(:cron_job_list) do
    [{ job_class: DummyJob, enabled: :default, cron_config: 'cron_config_disk_usage' }]
  end
  let(:cron_schedule) { '5 5 * * 5' }

  around do |example|
    saved = ENV.fetch('CRON_CONFIG_DISK_USAGE', nil)
    example.run
  ensure
    saved.nil? ? ENV.delete('CRON_CONFIG_DISK_USAGE') : ENV['CRON_CONFIG_DISK_USAGE'] = saved
  end

  it "initializes cron jobs at #{Time.zone.now.strftime('%Y-%m-%d-%A %H:%M:%S')}" do
    ENV['CRON_CONFIG_DISK_USAGE'] = cron_schedule
    Delayed::Job.where(queue: 'dummy').delete_all
    described_class.perform_now(cron_job_list)
    expect(Delayed::Job.where(queue: 'dummy').last&.cron).to(
      eq(cron_schedule),
      "Cron schedule is not set to #{cron_schedule}.\n " \
      "- ENV[CRON_CONFIG_DISK_USAGE]: #{ENV.fetch('CRON_CONFIG_DISK_USAGE', nil)}\n " \
      "- dummy DJ count: #{Delayed::Job.where(queue: 'dummy').count}",
    )
  end

  it "has initialized a reccuring job running next weekend at #{Time.zone.now.strftime('%Y-%m-%d-%a %H:%M:%S')}" do
    ENV.delete('CRON_CONFIG_DISK_USAGE')
    Delayed::Job.where(queue: 'dummy').delete_all
    described_class.perform_now(cron_job_list)

    # Fugit reads the cron in the server's local time zone, run_at is stored in UTC: a slot early on
    # Saturday (local) is still Friday in UTC. So the weekday is checked in local time, not in SQL.
    upcoming = Delayed::Job.where('run_at > ? and run_at < ?', Time.zone.now, 1.week.from_now)
                           .where(queue: 'dummy')
                           .where.not(cron: nil)
    expect(
      upcoming.count { |dj| dj.run_at.localtime.saturday? || dj.run_at.localtime.sunday? },
    ).to(
      eq(1),
      "Did not found a dummy job with a random weekend schedule.\n " \
      "- ENV[CRON_CONFIG_DISK_USAGE]: #{ENV.fetch('CRON_CONFIG_DISK_USAGE', nil)}\n " \
      "- dummy DJ count: #{(dj = Delayed::Job.where(queue: 'dummy')).count}\n " \
      "- #{dj.pluck(:run_at, :cron)}",
    )
  end
end
