# frozen_string_literal: true

require 'rails_helper'

RSpec.describe FilenameSanitizer do
  it 'keeps an ordinary file name' do
    expect(described_class.call('Spektrum 1 (final).jdx')).to eq('Spektrum 1 (final).jdx')
  end

  it 'replaces path and control characters with -' do
    expect(described_class.call("a/b\\c:d;e|f$g%h\ti\rj\nk\u202El.txt")).to eq('a-b-c-d-e-f-g-h-i-j-k-l.txt')
  end

  it 'strips surrounding whitespace before replacing' do
    expect(described_class.call("  report.pdf \n")).to eq('report.pdf')
  end

  it 'replaces invalid UTF-8', :aggregate_failures do
    sanitized = described_class.call("bad\xFF.txt")

    expect(sanitized).to eq("bad\u{FFFD}.txt")
    expect(sanitized).to be_valid_encoding
  end

  it 'converts another encoding to UTF-8', :aggregate_failures do
    sanitized = described_class.call((+"caf\xE9.txt").force_encoding(Encoding::ISO_8859_1))

    expect(sanitized).to eq('café.txt')
    expect(sanitized.encoding).to eq(Encoding::UTF_8)
  end
end
