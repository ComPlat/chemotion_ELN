# frozen_string_literal: true

require 'rails_helper'

describe Entities::ReactionVariationEntity do
  subject(:product) { described_class.represent(variation).serializable_hash.dig(:products, :'1') }

  let(:variation) { { id: 1, products: { '1': product_hash } } }
  let(:entry) { { value: 1.0, unit: 'g' } }
  let(:gas_fields) { %i[duration temperature concentration turnoverNumber turnoverFrequency] }

  context 'when a product has no aux' do
    let(:product_hash) { { mass: entry } }

    it 'serializes the product without the gas fields' do
      expect(product[:mass]).to eq(entry)
      expect(product.keys).not_to include(*gas_fields)
    end
  end

  context 'when a product is not a gas' do
    let(:product_hash) { { mass: entry, concentration: entry, aux: { gasType: 'off' } } }

    it 'omits the gas fields' do
      expect(product.keys).not_to include(*gas_fields)
    end
  end

  context 'when a product is a gas' do
    let(:product_hash) { { mass: entry, concentration: entry, aux: { gasType: 'gas' } } }

    it 'exposes the gas fields' do
      expect(product.keys).to include(*gas_fields)
      expect(product[:concentration]).to eq(entry)
    end
  end
end
