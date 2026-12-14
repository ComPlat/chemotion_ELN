# frozen_string_literal: true

require 'rails_helper'

RSpec.describe AppConfigTypecaster do
  context 'when type is JSON' do
    let(:typecaster) { described_class.new('JSON') }

    it 'returns nil for nil inputs' do
      expect(typecaster.cast(nil)).to be_nil
    end

    it 'parses JSON objects' do
      expect(typecaster.cast('')).to eq({})
      expect(typecaster.cast('{ "foo": "42", "bar": 23}')).to eq({ foo: '42', bar: 23 })
    end

    it 'symbolizes keys inside arrays of hashes' do
      expect(typecaster.cast('[{"foo": 1}, {"bar": 2}]')).to eq([{ foo: 1 }, { bar: 2 }])
    end

    it 'handles existing Ruby hashes' do
      expect(typecaster.cast({ 'foo' => { 'bar' => 42 } })).to eq(foo: { bar: 42 })
    end

    it 'handles nested arrays and hashes' do
      input = [{ 'foo' => { 'bar' => 42 } }]
      expected_value = [{ foo: { bar: 42 } }]

      expect(typecaster.cast(input)).to eq(expected_value)
    end

    it 'raises an error for invalid JSON' do
      expect { typecaster.cast('{invalid}') }.to raise_error(JSON::ParserError)
    end
  end

  context 'when type is integer' do
    let(:typecaster) { described_class.new('Integer') }

    it 'parses base 10 integers and removes whitespace' do
      [5, '5', '  5  ', '00005'].each do |value|
        expect(typecaster.cast(value)).to eq 5
      end
    end

    it 'rejects invalid inputs' do
      ['abc', '5.5', 5.5, ''].each do |value|
        expect { typecaster.cast(value) }.to raise_error(ArgumentError)
      end
    end

    it 'rejects invalid bases' do
      %w[0b01010 0o236 0xc4a z].each do |value|
        expect { typecaster.cast(value) }.to raise_error(ArgumentError)
      end
    end
  end

  context 'when type is regexp' do
    subject(:typecaster) { described_class.new('Regexp') }

    it 'builds a regular expression from a string' do
      expect(typecaster.cast('[a-zA-Z]+')).to eq(/[a-zA-Z]+/)
    end

    it 'returns regexp unchanged' do
      regexp = /[a-zA-Z]+/
      expect(typecaster.cast(regexp)).to equal(regexp)
    end

    it 'rejects invalid regexp' do
      expect { typecaster.cast('???') }.to raise_error(RegexpError)
    end
  end

  context 'when type is array' do
    let(:typecaster) { described_class.new('Array') }

    it 'parses arrays' do
      expect(typecaster.cast('["foo", "bar", "blim"]')).to eq %w[foo bar blim]
    end

    it 'treats an empty string as an empty array' do
      expect(typecaster.cast('')).to eq([])
    end

    it 'parses an empty JSON array' do
      expect(typecaster.cast('[]')).to eq([])
    end

    it 'handles arrays of hashes with symbolized keys' do
      expect(typecaster.cast(
               [
                 { 'foo' => 42 },
                 { 'bar' => { 'baz' => 23 } },
               ],
             )).to eq(
               [
                 { foo: 42 },
                 { bar: { baz: 23 } },
               ],
             )
    end

    it 'rejects non-array JSON values' do
      ['{}', '42', '"hello"', 'true', 'null'].each do |value|
        expect { typecaster.cast(value) }.to raise_error(ArgumentError)
      end
    end

    it 'rejects JSON objects instead of arrays' do
      expect { typecaster.cast('{"foo": 42}') }.to raise_error(ArgumentError)
    end
  end

  context 'when type is String' do
    let(:typecaster) { described_class.new('String') }

    it 'returns nil for nil inputs' do
      expect(typecaster.cast(nil)).to be_nil
    end

    it 'returns a string for non-nil inputs' do
      {
        'foobar' => 'foobar',
        1 => '1',
        true => 'true',
        [1, 2, 3] => '[1, 2, 3]',
        { foo: 42, bar: '23' } => '{:foo=>42, :bar=>"23"}',
      }.each do |input, expected_value|
        expect(typecaster.cast(input)).to eq(expected_value)
      end
    end
  end

  context 'when type is boolean' do
    let(:typecaster) { described_class.new('Boolean') }

    it 'returns true for boolean or string representations of true' do
      [true, 'true', '   true   '].each do |value|
        expect(typecaster.cast(value)).to be true
      end
    end

    it 'returns false for all other inputs' do
      [
        false,
        0,
        1,
        '',
        'abc',
        'True',
        'TRUE',
        'false',
        '  false  ',
        [1, 2],
        [true],
        { foo: 2 },
      ].each do |value|
        expect(typecaster.cast(value)).to be false
      end
    end
  end

  context 'when type is unsupported' do
    let(:typecaster) { described_class.new('Float') }

    it 'raises ArgumentError' do
      expect { typecaster.cast('12.5') }.to raise_error(ArgumentError)
    end
  end
end
