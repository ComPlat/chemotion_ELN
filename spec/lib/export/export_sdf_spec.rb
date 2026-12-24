# frozen_string_literal: true

require 'rails_helper'

describe Export::ExportSdf do
  subject(:exporter) { described_class.new }

  let(:ctab) do
    <<~CTAB
      null
        Ketcher  6232611422D 1   1.00000     0.00000     0

        1  0  0  0  0  0  0  0  0  0999 V2000
          2.0250   -2.0250    0.0000 R#   0  0  0  0  0  0  0  0  0  0  0  0
      M  END
    CTAB
  end

  describe '#validate_molfile' do
    it 'keeps the full molfile when the PolymersList block has a payload' do
      molfile = "#{ctab}> <PolymersList>\n0/95/1.00-1.00\n$$$$\n"

      expect(exporter.send(:validate_molfile, molfile)).to eq("#{ctab}> <PolymersList>\n0/95/1.00-1.00")
    end

    it 'keeps the full molfile when a TextNode block is present' do
      molfile = "#{ctab}> <TextNode>\n0#0ce7f3#t_95_0#label\n> </TextNode>\n$$$$\n"

      expect(exporter.send(:validate_molfile, molfile)).to eq(molfile.delete_suffix("$$$$\n").rstrip)
    end

    # Ketcher emits an empty "> <PolymersList>" for ordinary structures. Preserving it here would
    # write the tag into the exported SDF and carry it to whatever instance imports the file.
    it 'trims an empty PolymersList block down to the CTAB' do
      molfile = "#{ctab}> <PolymersList>\n$$$$\n"

      expect(exporter.send(:validate_molfile, molfile)).to eq(ctab.rstrip)
    end

    it 'still keeps the molfile when an empty PolymersList is followed by a TextNode block' do
      molfile = "#{ctab}> <PolymersList>\n> <TextNode>\n0#0ce7f3#t_95_0#label\n> </TextNode>\n$$$$\n"

      expect(exporter.send(:validate_molfile, molfile)).to eq(molfile.delete_suffix("$$$$\n").rstrip)
    end

    # The editor ends its molfile with its own "$$$$". Kept, it would end the SDF record before the
    # data fields, and an import would read those fields as a record of their own.
    it 'drops the editor record separator so the data fields stay in the same record' do
      molfile = "#{ctab}> <PolymersList>\n0/95/1.00-1.00\n$$$$\n"

      expect(exporter.send(:validate_molfile, molfile)).not_to include('$$$$')
    end

    it 'trims a plain molfile to the CTAB' do
      expect(exporter.send(:validate_molfile, ctab)).to eq(ctab.rstrip)
    end

    it 'returns the molfile unchanged when it carries no end-of-CTAB marker' do
      expect(exporter.send(:validate_molfile, "no ctab here\n")).to eq("no ctab here\n")
    end

    it 'returns an empty string for nil' do
      expect(exporter.send(:validate_molfile, nil)).to eq('')
    end
  end

  describe '#filter_with_permission_and_detail_level' do
    let(:samples) { instance_double(ActiveRecord::Result, columns: %w[s_id is_shared molfile user_labels updated_at]) }
    let(:sample) do
      { 'is_shared' => 'f', 'molfile' => ctab, 'user_labels' => 'BUGREPRO-A', 'updated_at' => '2026-11-06 10:00' }
    end

    before do
      exporter.instance_variable_set(:@samples, samples)
      exporter.generate_headers(:sample, described_class::EXCLUDED_COLUMNS)
    end

    it 'writes the values of underscored columns under their display tags' do
      sdf = exporter.send(:filter_with_permission_and_detail_level, sample)

      expect(sdf).to include(">  <USER_LABELS>\nBUGREPRO-A\n", ">  <UPDATED_AT>\n2026-11-06 10:00\n")
    end
  end
end
