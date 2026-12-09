## Prepare installation

**in config/ create**
- datacollectors.yml
- database.yml
- storage.yml
- indigo_service.yml (if indigo service is required)

**write temporary in run-ruby-dev.sh**
- rake db:create
- rake db:schema:load

## Installation

docker-compose -f docker-compose.dev.yml up

OR

docker-compose -f docker-compose.dev.yml up postgres app webpacker

## Working inside app container

docker exec -it chemotion_eln-app-1 /bin/bash

## DOCX report generation

Standard, supporting-information and spectrum reports render up to
`REPORT_DOCX_CHUNK_SIZE` selected items at a time (default: 10). Larger
selections download as one ZIP of numbered DOCX parts. The API accepts up
to 500 items per DOCX report. Reaction-list exports are unchanged.

`REPORT_MAX_RSS_GROWTH_MB` (default: 1400 MiB) limits how much the worker's
RSS (Resident Set Size) may grow while one report is generated, measured from its RSS when the
job starts. Memory a long-lived worker still holds from earlier jobs does not
count. The check runs before each Sablon render and before each further part,
never after the last one, so a finished report is always published. Set the
limit below the memory left to the worker after its idle RSS, leaving room
for one Sablon render and its image converters. Once over the limit, the job
stops, notifies the author, and does not publish an incomplete report.

Any other generation error is logged and stored on the report as "Report
could not be generated." instead of being retried; the archive list shows it
as failed. Elements deleted after the report was queued are left out.

To exercise both output formats and the memory guard in the test database
without exhausting the container:

```sh
RAILS_ENV=test bundle exec rspec spec/lib/reporter/worker_spec.rb
```

The boundary tests use two items per part and real reaction diagrams. The
memory tests simulate RSS growth per render against a 1 MiB limit rather
than allocating excess memory.

For capacity testing, the same fixture accepts a selection size in the
opt-in performance spec. Run each measurement in a fresh test process:

```sh
RAILS_ENV=test REPORT_FIXTURE_ITEMS=50 REPORT_DOCX_CHUNK_SIZE=10 \
  /usr/bin/time -v bundle exec rspec spec/performance/reporter/worker_spec.rb
```

On a 50-reaction fixture in the devcontainer, peak RSS (including test setup)
was 593 MiB at 10 items per render and 829 MiB at 25. One 50-item render
reached 1,295 MiB. The smaller default leaves more headroom for rich reports.
At 10 items per render, peak RSS stayed flat as the selection grew: 578 MiB
for 250 reactions and 597 MiB for 500.
