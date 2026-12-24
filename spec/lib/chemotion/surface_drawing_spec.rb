# frozen_string_literal: true

require 'rails_helper'

RSpec.describe Chemotion::SurfaceDrawing do
  def atom_row(x_pos, y_pos, symbol)
    format('%<x>10.4f%<y>10.4f%<z>10.4f %<s>-3s 0  0  0  0  0  0  0  0  0  0  0  0',
           x: x_pos, y: y_pos, z: 0.0, s: symbol)
  end

  # atoms: [[x, y, symbol], ...]; bonds: [[from, to, type], ...] with 1-based atom numbers.
  def v2000(atoms, bonds = [], props: [], data: [])
    counts = format('%<a>3d%<b>3d  0  0  0  0  0  0  0  0999 V2000', a: atoms.size, b: bonds.size)
    bond_rows = bonds.map { |a, b, type| format('%<a>3d%<b>3d%<t>3d  0', a: a, b: b, t: type) }
    ['', '  Ketcher', '', counts, *atoms.map { |a| atom_row(*a) }, *bond_rows,
     *props, 'M  END', *data, '$$$$', ''].join("\n")
  end

  def polymers(list)
    ['> <PolymersList>', list]
  end

  def drawing(...)
    described_class.new(v2000(...))
  end

  def shape_list(drawing)
    drawing.shapes.map { |s| [s.atom, s.template_id, s.height, s.width] }
  end

  let(:pure_atoms) { [[0, 0, 'R#'], [6, 0, 'R#'], [0, -3, 'R#']] }
  let(:mixed_atoms) { [[0, 0, 'C'], [1, 0, 'R#'], [2, 0, 'N'], [3, 0, 'R#']] }
  let(:mixed_bonds) { [[1, 2, 1], [2, 3, 1], [3, 4, 1]] }

  describe '#shapes' do
    it 'takes each template and size from the entry with the same atom index' do
      result = drawing(pure_atoms, data: polymers('2/5/1.00-4.00 0/95/1.25-1.50 1/96/1.00-2.00'))
      expect(shape_list(result)).to eq([[0, 95, 1.25, 1.5], [1, 96, 1.0, 2.0], [2, 5, 1.0, 4.0]])
    end

    it 'keeps the atom coordinates' do
      result = drawing(pure_atoms, data: polymers('0/95/1-1 1/95/1-1 2/95/1-1'))
      expect(result.shapes.map { |s| [s.x, s.y] }).to eq([[0.0, 0.0], [6.0, 0.0], [0.0, -3.0]])
    end

    it 'reads the short forms as bead and surface in their catalogue sizes' do
      result = drawing(pure_atoms, data: polymers('0 1s 2s/1.50-3.00'))
      expect(shape_list(result)).to eq([[0, 95, 1.0, 1.0], [1, 96, 1.0, 2.0], [2, 96, 1.5, 3.0]])
    end

    it 'pairs by order when a drawing without real atoms has other indices' do
      result = drawing(pure_atoms, data: polymers('1/5/1-1 3/6/1-1 4/7/1-1'))
      expect(result.shapes.map { |s| [s.atom, s.template_id] }).to eq([[0, 6], [1, 5], [2, 7]])
    end

    it 'places a surface saved by Ketcher (Ns/size) on its atom in a mixed drawing', :aggregate_failures do
      atoms = [[0, 0, 'R#'], [1, 0, 'C'], [2, 0, 'R#'], [3, 0, 'C'], [4, 0, 'C'], [5, 0, 'R#']]
      bonds = [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 6, 1]]
      result = drawing(atoms, bonds, data: polymers('2/95/1.00-1.00 5s/1.00-2.00'))
      expect(shape_list(result)).to eq([[2, 95, 1.0, 1.0], [5, 96, 1.0, 2.0]])
      expect(result.locked).to eq([0])
    end

    it 'draws a placeholder without an entry as a bead when there are no real atoms' do
      result = drawing(pure_atoms, data: polymers('0/5/1-1 1/6/1-1'))
      expect(shape_list(result).last).to eq([2, 95, 1.0, 1.0])
    end

    it 'takes sizes from a SurfaceChemistry block that matches the atoms' do
      block = { v: 2, shapes: [{ atom: 0, template: 5, h: 1.375, w: 2.125 }], bonds: [] }.to_json
      result = drawing([[0, 0, 'R#']], data: polymers('0/5/1.38-2.13') + ['> <SurfaceChemistry>', block])
      expect(shape_list(result)).to eq([[0, 5, 1.375, 2.125]])
    end

    it 'ignores a SurfaceChemistry block that does not match the atoms' do
      block = { v: 2, shapes: [{ atom: 1, template: 5, h: 9, w: 9 }], bonds: [] }.to_json
      result = drawing([[0, 0, 'R#']], data: polymers('0/95/1-1') + ['> <SurfaceChemistry>', block])
      expect(shape_list(result)).to eq([[0, 95, 1.0, 1.0]])
    end

    it 'reads a molfile whose first header line is missing' do
      molfile = v2000(pure_atoms, data: polymers('0/5/1-1 1/6/1-1 2/7/1-1')).sub("\n", '')
      expect(described_class.new(molfile).shapes.map(&:template_id)).to eq([5, 6, 7])
    end

    it 'reads the list when it comes before the end of the connection table' do
      result = drawing([[0, 0, 'R#'], [1, 0, 'N']], [[1, 2, 1]],
                       props: polymers('0/5/1-1') + ['M  CHG  1   2   1'])
      expect(shape_list(result)).to eq([[0, 5, 1.0, 1.0]])
    end
  end

  describe 'drawings that cannot be drawn reliably' do
    it 'refuses a list that names a real atom of a mixed drawing' do
      expect { drawing(mixed_atoms, mixed_bonds, data: polymers('0/95/1-1 1/95/1-1')) }
        .to raise_error(described_class::Error, /PolymersList/)
    end

    it 'refuses more entries than there are placeholders' do
      expect { drawing([[0, 0, 'R#']], data: polymers('0/95/1-1 1/95/1-1')) }
        .to raise_error(described_class::Error, /PolymersList/)
    end

    it 'refuses a V2000 file without room for the reference atoms' do
      atoms = [[0, 0, 'R#']] + Array.new(996) { |i| [i, 1, 'C'] }
      expect { drawing(atoms, data: polymers('0/95/1-1')).render_ctab }
        .to raise_error(described_class::Error, /too many atoms/)
    end

    ['', 'not a molfile', "\n\n\n  5  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n"].each do |molfile|
      it "refuses #{molfile.inspect}" do
        expect { described_class.new(molfile) }.to raise_error(described_class::Error)
      end
    end
  end

  describe 'stored molfiles' do
    # Read as bytes, as they come from the database.
    let(:stored) { file_fixture('polymer_with_textnode.mol').read.b }

    def label(molfile)
      described_class.new(molfile).shapes.first.label.runs.pluck(:text).join
    end

    it 'keeps the characters of a label that are not ASCII', :aggregate_failures do
      expect(label(stored)).to include('α-Al2O3')
      expect(label(stored)).not_to include('?', "\u{FFFD}")
    end

    it 'keeps the other characters of a label with an invalid byte', :aggregate_failures do
      broken = stored.sub('Al2O3'.b, "Al2O3\xB0".b)
      expect(label(broken)).to include('α-Al2O3')
      expect(label(broken.force_encoding('UTF-8'))).to include('α-Al2O3')
    end

    it 'prefers the full list over one with only the indices' do
      data = ['> <PolymersList>', '0 1', '> <PolymersList>', '0/5/2.0-2.0 1/6/3.0-3.0']
      expect(shape_list(drawing([[0, 0, 'R#'], [1, 2, 'R#']], data: data)))
        .to eq([[0, 5, 2.0, 2.0], [1, 6, 3.0, 3.0]])
    end
  end

  describe 'unusual input' do
    def block(shape, bonds = [])
      json = { v: 2, shapes: [{ atom: 0, template: 95, h: 1, w: 1 }.merge(shape)], bonds: bonds }.to_json
      ['> <PolymersList>', '0/95/1-1', '> <SurfaceChemistry>', json]
    end

    def refused(...)
      raise_error(Chemotion::SurfaceCtab::Error, ...)
    end

    {
      'a list entry without an atom' => '/',
      'a list entry without a number' => 'x/95/1-1 /',
    }.each do |name, list|
      it "refuses or reads #{name}, but does not break" do
        drawing([[0, 0, 'C'], [1, 0, 'R#']], data: polymers(list))
      rescue Chemotion::SurfaceCtab::Error => e
        expect(e.message).to be_present
      end
    end

    it 'refuses a property line with an atom but no value' do
      result = drawing([[0, 0, 'C'], [1, 0, 'R#']], props: ['M  CHG  1   1'], data: polymers('1/95/1-1'))
      expect { result.render_ctab }.to refused
    end

    it 'refuses a size that does not fit in a picture', :aggregate_failures do
      ['9' * 400, '10000'].each do |size|
        expect { drawing([[0, 0, 'R#']], data: polymers("0/95/1-#{size}")) }.to refused(/size/)
      end
    end

    it 'refuses a label position that does not fit in a picture', :aggregate_failures do
      [1e9, -1e9].each do |dx|
        data = block({ label: { text: 'far', dx: dx, dy: 0 } })
        expect { drawing([[0, 0, 'R#']], data: data) }.to refused(/label/)
      end
    end

    it 'refuses a bond without a length, because Indigo would move the atoms' do
      expect { drawing([[0, 0, 'R#'], [0, 0, 'R#']], [[1, 2, 1]], data: polymers('0/95/1-1 1/95/1-1')) }
        .to refused(/length/)
    end

    context 'with a repeated unit (MUL) as Ketcher saves it, its copy on top of the unit' do
      let(:mul_atoms) { [[0, 0, 'C'], [1, 0, 'O'], [2, 0, 'R#'], [1, 0, 'O']] }
      let(:mul_bonds) { [[1, 2, 1], [2, 4, 1], [4, 3, 1]] }
      let(:mul_props) { ['M  STY  1   1 MUL', 'M  SAL   1  2   2   4', 'M  SPA   1  1   2', 'M  SMT   1 2'] }

      it 'accepts the bond without a length between the unit and its copy, which Indigo does not draw' do
        result = drawing(mul_atoms, mul_bonds, props: mul_props, data: polymers('2/95/1-1'))
        expect(shape_list(result)).to eq([[2, 95, 1.0, 1.0]])
      end

      it 'accepts it in a V3000 file' do
        molfile = ['', '', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
                   'M  V30 COUNTS 4 3 1 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 C 0 0 0 0', 'M  V30 2 O 1 0 0 0',
                   'M  V30 3 R# 2 0 0 0', 'M  V30 4 O 1 0 0 0', 'M  V30 END ATOM', 'M  V30 BEGIN BOND',
                   'M  V30 1 1 1 2', 'M  V30 2 1 2 4', 'M  V30 3 1 4 3', 'M  V30 END BOND', 'M  V30 BEGIN SGROUP',
                   'M  V30 1 MUL 0 ATOMS=(2 2 4) XBONDS=(2 1 3) PATOMS=(1 2) MULT=2', 'M  V30 END SGROUP',
                   'M  V30 END CTAB', 'M  END', *polymers('2/95/1-1'), '$$$$'].join("\n")
        expect(shape_list(described_class.new(molfile))).to eq([[2, 95, 1.0, 1.0]])
      end

      it 'still refuses a bond without a length between atoms that are not copies' do
        atoms = mul_atoms + [[0, 0, 'N']]
        expect { drawing(atoms, [*mul_bonds, [1, 5, 1]], props: mul_props, data: polymers('2/95/1-1')) }
          .to refused(/length/)
      end
    end

    it 'uses the text of a label whose runs are null' do
      result = drawing([[0, 0, 'R#']], data: block({ label: { text: 'plain', runs: nil, dx: 1, dy: 0 } }))
      expect(result.shapes.first.label.runs).to eq([{ text: 'plain' }])
    end

    it 'ignores a SurfaceChemistry block whose shapes are not a list' do
      data = [*polymers('0/95/1-1'), '> <SurfaceChemistry>', '{"v":2,"shapes":{"atom":0},"bonds":7}']
      expect(shape_list(drawing([[0, 0, 'R#']], data: data))).to eq([[0, 95, 1.0, 1.0]])
    end

    it 'ignores a Draft.js style whose range is not a number' do
      text = { blocks: [{ text: 'Si', inlineStyleRanges: [{ offset: [], length: {}, style: 'BOLD' }] }] }.to_json
      data = [*polymers('0/95/1-1'), '> <TextNode>', "0#key#t_95_0##{text}", '> </TextNode>']
      expect(drawing([[0, 0, 'R#']], data: data).shapes.first.label.runs).to eq([{ text: 'Si' }])
    end

    context 'with V3000 rows that occur more than once' do
      def v3000(*extra)
        ['', '', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0',
         'M  V30 BEGIN ATOM', 'M  V30 1 R# 0 0 0 0', 'M  V30 2 C 1 0 0 0', 'M  V30 END ATOM',
         'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 END BOND', *extra, 'M  V30 END CTAB', 'M  END',
         *polymers('0/95/1-1'), '$$$$'].join("\n")
      end

      it 'keeps a row of another block that looks like a bond row' do
        molfile = v3000('M  V30 BEGIN SGROUP', 'M  V30 1 1 1 2', 'M  V30 END SGROUP')
        expect(described_class.new(molfile).render_ctab.lines.map(&:chomp).each_cons(2))
          .to include(['M  V30 BEGIN SGROUP', 'M  V30 1 1 1 2'])
      end

      it 'refuses a second atom block, whose atoms would be drawn as well' do
        molfile = v3000('M  V30 BEGIN ATOM', 'M  V30 1 N 5 5 0 0', 'M  V30 END ATOM')
        expect { described_class.new(molfile) }.to refused(/block/)
      end
    end
  end

  describe '#locked' do
    it 'lists the plain R# atoms of a mixed drawing that are not shapes' do
      result = drawing(mixed_atoms, mixed_bonds, data: polymers('3/95/1-1'))
      expect([result.shapes.map(&:atom), result.locked]).to eq([[3], [1]])
    end

    it 'leaves numbered R groups to Indigo' do
      result = drawing(mixed_atoms, mixed_bonds, props: ['M  RGP  1   2   1'], data: polymers('3/95/1-1'))
      expect(result.locked).to be_empty
    end
  end

  describe 'labels' do
    def draft(text, ranges = [])
      { blocks: [{ key: 'k', text: text, inlineStyleRanges: ranges }], entityMap: {} }.to_json
    end

    def label_of(*lines)
      drawing([[0, 0, 'R#']], data: polymers('0/95/1-2') + ['> <TextNode>', *lines, '> </TextNode>']).shapes[0].label
    end

    it 'reads the text and formatting of a Draft.js label' do
      label = label_of("0#k#t_95_0##{draft('H2O', [{ offset: 1, length: 1, style: 'SUBSCRIPT' }])}")
      expect(label.runs).to eq([{ text: 'H' }, { text: '2', sub: true }, { text: 'O' }])
    end

    it 'puts a label without a stored position to the right of its shape' do
      label = label_of("0#k#t_95_0##{draft('x')}")
      expect([label.dx, label.dy]).to eq([1.25, 0.0])
    end

    it 'reads the paragraphs form and the three-field form' do
      json = { paragraphs: [{ parts: [{ text: 'a' }, { text: 'b', bold: true }] }, { parts: [{ text: 'c' }] }] }.to_json
      expect(label_of("0#t_95_0##{json}").runs)
        .to eq([{ text: 'a' }, { text: 'b', bold: true }, { text: ' c' }])
    end

    it 'counts shapes, not atoms, in the label index' do
      result = drawing(mixed_atoms, mixed_bonds,
                       data: polymers('1/95/1-1 3/95/1-1') +
                             ['> <TextNode>', "1#k#t_95_1##{draft('second')}", '> </TextNode>'])
      expect(result.shapes.map { |s| s.label&.runs }).to eq([nil, [{ text: 'second' }]])
    end

    it 'trusts the number in the alias over the first field' do
      result = drawing(pure_atoms,
                       data: polymers('0/95/1-1 1/95/1-1 2/95/1-1') +
                             ['> <TextNode>', "0#k#t_95_2##{draft('third')}", '> </TextNode>'])
      expect(result.shapes.map { |s| s.label.present? }).to eq([false, false, true])
    end

    it 'uses text that is not JSON as it is' do
      expect(label_of('0#k#t_95_0#Plain #1').runs).to eq([{ text: 'Plain #1' }])
    end

    it 'prefers a matching SurfaceChemistry block, with its position' do
      block = { v: 2, bonds: [], shapes: [{ atom: 0, template: 95, h: 1, w: 1,
                                            label: { text: 'H+', dx: -0.5, dy: 1.25,
                                                     runs: [{ t: 'H' }, { t: '+', sup: true }] } }] }.to_json
      label = drawing([[0, 0, 'R#']], data: polymers('0/95/1-1') + ['> <SurfaceChemistry>', block]).shapes[0].label
      expect([label.runs, label.dx, label.dy]).to eq([[{ text: 'H' }, { text: '+', sup: true }], -0.5, 1.25])
    end
  end

  describe '#bonds' do
    it 'lists the bonds with a shape at an end, and marks dative ones' do
      result = drawing([[0, 0, 'R#'], [1, 0, 'N'], [2, 0, 'C']], [[2, 1, 9], [2, 3, 1]], data: polymers('0/95/1-1'))
      expect(result.bonds.map(&:to_a)).to eq([[1, 0, true]])
    end

    it 'reads V3000 atom numbers that are not in order' do
      molfile = ['', '', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
                 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM', 'M  V30 7 N 1 0 0 0', 'M  V30 3 R# 0 0 0 0',
                 'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 9 7 3', 'M  V30 END BOND', 'M  V30 END CTAB',
                 'M  END', '> <PolymersList>', '1/95/1-1', '$$$$'].join("\n")
      expect(described_class.new(molfile).bonds.map(&:to_a)).to eq([[0, 1, true]])
    end
  end

  describe '#render_ctab' do
    let(:lines) { ctab.split("\n") }

    context 'with a V2000 molfile' do
      let(:ctab) do
        drawing(mixed_atoms, mixed_bonds,
                props: ['A    4', 't_95_0', 'M  CHG  2   3   1   4   1', 'M  RGP  1   4   1', 'M  ISO  1   1  13'],
                data: polymers('3/95/1-1')).render_ctab
      end

      it 'sends shapes and plain R# as a pseudo-atom' do
        expect(lines[4, 4].map { |l| l[31, 3].strip }).to eq(%w[C Z N Z])
      end

      it 'adds a reference triangle and two pseudo-atoms left of the drawing' do
        expect(lines[8, 5]).to eq([atom_row(-7, 0, 'C'), atom_row(-6, 0, 'C'),
                                   atom_row(-6.5, Math.sqrt(3) / 2, 'C'), atom_row(-8, 0, 'Z'),
                                   atom_row(-10, 0, 'Z')])
      end

      it 'counts the added atoms and bonds' do
        expect([lines[3][0, 6], lines[16, 4]])
          .to eq(['  9  7', ['  5  6  1  0', '  6  7  1  0', '  7  5  1  0', '  8  5  1  0']])
      end

      it 'drops what belongs to shapes and keeps the chemistry' do
        expect(lines[20..]).to eq(['M  CHG  1   3   1', 'M  ISO  1   1  13', 'M  END'])
      end

      it 'leaves the header empty' do
        expect(lines[0, 3]).to eq(['', '', ''])
      end
    end

    # IndigoService removes blank lines, so the next line would become the text of an empty alias.
    it 'leaves out the empty aliases of real atoms, but not the lines after them' do
      ctab = drawing(mixed_atoms, mixed_bonds,
                     props: ['A    1', '', 'A    3', '  ', 'M  CHG  1   3   1'],
                     data: polymers('3/95/1-1')).render_ctab
      expect(ctab).to end_with("\n  8  5  1  0\nM  CHG  1   3   1\nM  END\n")
    end

    it 'keeps the other aliases of real atoms' do
      ctab = drawing(mixed_atoms, mixed_bonds,
                     props: ['A    1', 'Me', 'A    3', '', 'M  CHG  1   3   1'],
                     data: polymers('3/95/1-1')).render_ctab
      expect(ctab).to end_with("\n  8  5  1  0\nA    1\nMe\nM  CHG  1   3   1\nM  END\n")
    end

    it 'leaves a list inside the connection table out, but not the lines after it' do
      ctab = drawing([[0, 0, 'R#'], [1, 0, 'N']], [[1, 2, 1]],
                     props: polymers('0/5/1-1') + ['M  CHG  1   2   1']).render_ctab
      expect(ctab).to end_with("\nM  CHG  1   2   1\nM  END\n")
      expect(ctab).not_to include('PolymersList')
    end

    context 'with a V3000 molfile' do
      let(:ctab) do
        described_class.new(['', '', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
                             'M  V30 COUNTS 2 0 0 0 1', 'M  V30 BEGIN ATOM', 'M  V30 1 R# 0 0 0 0 -',
                             'M  V30 RGROUPS=(1 1)', 'M  V30 2 N 4 1 0 0 CHG=1', 'M  V30 END ATOM',
                             'M  V30 BEGIN COLLECTION', 'M  V30 MDLV30/STEABS ATOMS=(1 2)', 'M  V30 END COLLECTION',
                             'M  V30 END CTAB', 'M  END', '> <PolymersList>', '0/95/1-1', '$$$$'].join("\n"))
                       .render_ctab
      end

      it 'replaces shape rows and adds the reference atoms' do
        start = lines.index('M  V30 BEGIN ATOM') + 1
        expect(lines[start, 7]).to eq(['M  V30 1 Z 0 0 0 0', 'M  V30 2 N 4 1 0 0 CHG=1',
                                       'M  V30 3 C -7.0000 0.0000 0 0', 'M  V30 4 C -6.0000 0.0000 0 0',
                                       'M  V30 5 C -6.5000 0.8660 0 0', 'M  V30 6 Z -8.0000 0.0000 0 0',
                                       'M  V30 7 Z -10.0000 0.0000 0 0'])
      end

      it 'adds the bond block a drawing without bonds does not have' do
        start = lines.index('M  V30 BEGIN BOND')
        expect(lines[start, 6]).to eq(['M  V30 BEGIN BOND', 'M  V30 1 1 3 4', 'M  V30 2 1 4 5',
                                       'M  V30 3 1 5 3', 'M  V30 4 1 6 3', 'M  V30 END BOND'])
      end

      it 'counts the additions and keeps the other blocks', :aggregate_failures do
        expect(lines).to include('M  V30 COUNTS 7 4 0 0 1', 'M  V30 MDLV30/STEABS ATOMS=(1 2)')
        expect(lines.last).to eq('M  END')
      end
    end

    # A collapsed superatom hides its atoms, and with them the bonds of shapes to those atoms.
    context 'with superatoms' do
      def sty(groups)
        groups.each_slice(8).map do |slice|
          format('M  STY%3d', slice.size) + slice.map { |n, type| format('%<n>4d %<t>3s', n: n, t: type) }.join
        end
      end

      def v2000_groups(groups, *extra)
        drawing(mixed_atoms, mixed_bonds, props: [*sty(groups), *extra], data: polymers('3/95/1-1'))
      end

      def v3000_groups(*rows)
        described_class.new(['', '', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
                             'M  V30 COUNTS 2 1 1 0 0', 'M  V30 BEGIN ATOM', 'M  V30 1 R# 0 0 0 0',
                             'M  V30 2 N 1 0 0 0', 'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2',
                             'M  V30 END BOND', 'M  V30 BEGIN SGROUP', *rows.map { |row| "M  V30 #{row}" },
                             'M  V30 END SGROUP', 'M  V30 END CTAB', 'M  END', *polymers('0/95/1-1'), '$$$$']
                              .join("\n"))
      end

      it 'shows every superatom expanded to Indigo, in V2000' do
        ctab = v2000_groups([[1, 'SUP'], [2, 'SUP']]).render_ctab
        expect(ctab).to end_with("\nM  STY  2   1 SUP   2 SUP\nM  SDS EXP  2   1   2\nM  END\n")
      end

      it 'leaves other groups, and superatoms already shown expanded, as they are' do
        ctab = v2000_groups([[1, 'SUP'], [2, 'SRU'], [3, 'SUP']], 'M  SDS EXP  1   1').render_ctab
        expect(ctab).to end_with("\nM  SDS EXP  1   1\nM  SDS EXP  1   3\nM  END\n")
      end

      it 'lists at most 15 groups on a line' do
        ctab = v2000_groups(Array.new(16) { |i| [i + 1, 'SUP'] }).render_ctab
        expect(ctab.lines.grep(/SDS EXP/).map(&:chomp))
          .to eq(["M  SDS EXP 15#{(1..15).map { |n| format('%4d', n) }.join}", 'M  SDS EXP  1  16'])
      end

      it 'adds nothing for other groups' do
        expect(v2000_groups([[1, 'SRU']]).render_ctab).not_to include('SDS')
      end

      it 'shows every superatom expanded to Indigo, in V3000' do
        lines = v3000_groups('1 SUP 0 ATOMS=(1 2) LABEL=Boc', '2 SRU 0 ATOMS=(1 2)', '3 SUP 0 ATOMS=(1 2) ESTATE=E',
                             '4 SUP 0 ATOMS=(1 2) LABEL="x ESTATE=E"').render_ctab.split("\n")
        start = lines.index('M  V30 BEGIN SGROUP') + 1
        expect(lines[start, 4]).to eq(['M  V30 1 SUP 0 ATOMS=(1 2) LABEL=Boc ESTATE=E', 'M  V30 2 SRU 0 ATOMS=(1 2)',
                                       'M  V30 3 SUP 0 ATOMS=(1 2) ESTATE=E',
                                       'M  V30 4 SUP 0 ATOMS=(1 2) LABEL="x ESTATE=E" ESTATE=E'])
      end
    end

    # Indigo draws query marks beside their atom, so marks of a shape or a plain R# would be left in the picture.
    context 'with query features' do
      def queries(*props)
        drawing(mixed_atoms, mixed_bonds, props: props, data: polymers('3/95/1-1')).render_ctab
      end

      it 'leaves out the query marks of shapes and plain R#, and keeps those of other atoms' do
        ctab = queries('M  RBC  3   1   2   2   2   4  -2', 'M  SUB  2   2   2   3   3', 'M  UNS  1   4   1',
                       'M  APO  2   1   1   2   3')
        expect(ctab).to end_with("\n  8  5  1  0\nM  RBC  1   1   2\nM  SUB  1   3   3\nM  APO  1   1   1\nM  END\n")
      end

      it 'keeps atom lists and custom queries as they are' do
        ctab = queries('M  ALS   3  2 F C   N   ', 'M  MRV SMA   1 [#6;R]')
        expect(ctab).to end_with("\n  8  5  1  0\nM  ALS   3  2 F C   N\nM  MRV SMA   1 [#6;R]\nM  END\n")
      end
    end
  end

  describe '#mean_bond_length' do
    it 'includes the four reference bonds of length 1' do
      result = drawing([[0, 0, 'R#'], [5, 0, 'R#']], [[1, 2, 1]], data: polymers('0/95/1-1 1/95/1-1'))
      expect(result.mean_bond_length).to be_within(1e-4).of(1.8)
    end
  end

  describe '#key' do
    let(:list) { polymers('0/95/1-1 1/95/1-1 2/95/1-1') }
    let(:molfile) { v2000(pure_atoms, data: list) }
    let(:key) { described_class.new(molfile).key }

    it 'does not depend on the header or the line endings' do
      other = molfile.sub('  Ketcher', '  Other 1230').gsub("\n", "\r\n")
      expect(described_class.new(other).key).to eq(key)
    end

    it 'changes with the size of a shape' do
      expect(described_class.new(molfile.sub('1/95/1-1', '1/95/1-2')).key).not_to eq(key)
    end

    it 'changes with a label' do
      labelled = v2000(pure_atoms, data: list + ['> <TextNode>', '0#k#t_95_0#x', '> </TextNode>'])
      expect(described_class.new(labelled).key).not_to eq(key)
    end

    it 'changes with the structure' do
      expect(described_class.new(v2000(pure_atoms, [[1, 2, 1]], data: list)).key).not_to eq(key)
    end
  end
end
