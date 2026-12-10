# frozen_string_literal: true

require 'rails_helper'
# As app/pdfs/code_pdf.rb requires them: barby loads a 2D barcode (and with it
# the native semacode encoder) only on demand, so a run of this file alone
# would otherwise fail on an uninitialized constant.
require 'barby'
require 'barby/barcode/data_matrix'

# Every gem here is a C extension that can build, load and still compute wrong. One probe per gem,
# over the call path the application uses.
RSpec.describe 'native extensions' do # rubocop:disable RSpec/DescribeClass
  # Long enough for ICU to have something to look at.
  let(:latin1_text) { 'Grüße aus Karlsruhe. ' * 8 }

  def molfile_for(smiles)
    Chemotion::OpenBabelService.molfile_from_cano_smiles(smiles)
  end

  def mol_vect(smiles)
    Rinchi::MolVect.new.tap { |vect| vect.push(molfile_for(smiles)) }
  end

  it 'openbabel reads SMILES and writes a molfile' do
    molfile = molfile_for('CCO')

    expect(molfile).to include('M  END')
    expect(molfile.lines.grep(/ (C|O) /).size).to eq(3)
  end

  # The InChIKey of ethanol is public knowledge, so a wrong answer is recognisable as wrong.
  it 'inchi-gem turns ethanol into its known InChIKey' do
    info = Chemotion::OpenBabelService.inchi_info(molfile_for('CCO'))

    expect(info[:inchi]).to eq('InChI=1S/C2H6O/c1-2-3/h3H,2H2,1H3')
    expect(info[:inchikey]).to eq('LFQSCWFLJHTTHZ-UHFFFAOYSA-N')
  end

  # Built the way ReactionRinchi#invoke_rinchis builds it: acetaldehyde → ethanol.
  it 'rinchi-gem converts a reaction over MolVect' do
    rinchi_string, _long_key, short_key, = Rinchi.convert(
      mol_vect('CC=O'), mol_vect('CCO'), Rinchi::MolVect.new
    )

    expect(rinchi_string).to include('C2H4O', 'C2H6O')
    # The direction layer: C2H4O sorts before C2H6O, so the educts stand
    # first and the reaction reads forwards.
    expect(rinchi_string).to include('/d+')
    # The truncated InChIKeys of both molecules — a key from a cached or empty
    # conversion carries neither.
    expect(short_key).to include('IKHGUXGNUI', 'LFQSCWFLJH')
  end

  # The conversion names the encoding itself: the probe must not depend on what ICU guesses for a short text.
  it 'charlock_holmes detects an encoding and converts from it' do
    latin1 = latin1_text.encode('ISO-8859-1')

    expect(CharlockHolmes::EncodingDetector.detect(latin1)[:encoding]).to be_present
    expect(CharlockHolmes::Converter.convert(latin1, 'ISO-8859-1', 'UTF-8')).to eq(latin1_text)
  end

  it 'sassc renders a stylesheet' do
    expect(SassC::Engine.new('a { b: c; }').render).to include('b: c')
  end

  # semacode is the native encoder behind Barby::DataMatrix; a data matrix is square.
  it 'semacode encodes a data matrix through Barby' do
    rows = Barby::DataMatrix.new('CHEMOTION').encoding

    expect(rows.size).to eq(rows.first.size)
    expect(rows.join).to match(/\A[01]+\z/)
    expect(rows.join).to include('1')
  end
end
