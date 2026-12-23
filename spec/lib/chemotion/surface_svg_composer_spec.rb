# frozen_string_literal: true

require 'rails_helper'

# spec/fixtures/surface_chemistry holds made-up drawings (.mol), what is sent to Indigo for them (.ctab) and
# the unchanged answer of Indigo 1.49.0 (.indigo.svg).
RSpec.describe Chemotion::SurfaceSvgComposer do
  let(:unit) { 40.0 }
  let(:indigo_url) { 'http://indigo.test/' }

  def fixture(name)
    Rails.root.join('spec/fixtures/surface_chemistry', name).read
  end

  def stub_indigo(name, body: fixture("#{name}.indigo.svg"), status: 200)
    stub_request(:post, "#{indigo_url}v2/indigo/render")
      .with { |request| JSON.parse(request.body)['struct'] == fixture("#{name}.ctab") }
      .to_return(status: status, body: body)
  end

  def compose(name)
    stub_indigo(name)
    Nokogiri::XML(described_class.render(fixture("#{name}.mol"))).remove_namespaces!
  end

  def attributes(node, *names)
    names.map { |name| node[name].to_f }
  end

  def image(doc, atom)
    doc.at_xpath("//image[@data-atom='#{atom}']")
  end

  # The straight lines of the bonds, in the coordinates of the shapes (molfile units * 40, y down).
  def lines(doc)
    structure = doc.at_xpath('//g[@data-part="structure"]')
    doc.xpath('//path[@transform]').filter_map do |path|
      next unless path['d'].match?(/\A\s*M \S+ \S+ L \S+ \S+\s*\z/)

      points = path['d'].split.values_at(1, 2, 4, 5).map(&:to_f).each_slice(2)
      points.map { |point| transform(structure, transform(path, point)) }
    end
  end

  def transform(node, point)
    a, _, _, d, e, f = node['transform'].scan(/-?[\d.]+/).map(&:to_f)
    [(point[0] * a) + e, (point[1] * d) + f]
  end

  def line_ends(doc)
    lines(doc).flatten(1)
  end

  def at(x_pos, y_pos)
    [x_pos * unit, -y_pos * unit]
  end

  def be_near(point, tolerance = 0.5)
    satisfy("be within #{tolerance} px of #{point}") { |x, y| Math.hypot(x - point[0], y - point[1]) <= tolerance }
  end

  before do
    allow(Rails.configuration.indigo_service)
      .to receive_messages(indigo_service_url: indigo_url, disabled?: false)
  end

  describe 'shapes' do
    it 'draws every shape at its atom, in its own size' do
      boxes = compose('mixed').xpath('//image').map do |node|
        [node['data-atom'], *attributes(node, 'x', 'y', 'width', 'height')]
      end
      expect(boxes).to contain_exactly(['2', 100.0, -20.0, 40.0, 40.0], ['5', 175.0, -85.0, 10.0, 10.0],
                                       ['6', -60.0, 135.0, 120.0, 50.0])
    end

    it 'uses the picture of each template and stretches it to the size of the shape', :aggregate_failures do
      doc = compose('pure')
      expect(image(doc, 0)['href']).to eq(Chemotion::SurfaceTemplates.data_uri(95))
      expect(image(doc, 1)['href']).to eq(Chemotion::SurfaceTemplates.data_uri(96))
      expect(doc.xpath('//image/@preserveAspectRatio').map(&:value).uniq).to eq(['none'])
    end

    # Support Mono (31) was 2 x 2 before its picture was cropped to 0.78 x 2; such drawings keep their box.
    it 'does not stretch the picture of a shape saved with the size it had before', :aggregate_failures do
      stub_indigo('pure')
      molfile = fixture('pure.mol').sub('0 1s 2s/1.50-3.00', '0/31/2.00-2.00 1s 2s/1.50-3.00')
      doc = Nokogiri::XML(described_class.render(molfile)).remove_namespaces!
      expect(attributes(image(doc, 0), 'width', 'height')).to eq([2 * unit, 2 * unit])
      expect(image(doc, 0)['href']).to eq(Chemotion::SurfaceTemplates.data_uri(31))
      expect(image(doc, 0)['preserveAspectRatio']).to eq('xMidYMid meet')
      expect(image(doc, 2)['preserveAspectRatio']).to eq('none') # a surface is stretched on purpose
    end

    it 'draws the shapes over the bonds, and the labels over the shapes' do
      order = compose('mixed').xpath('//g[@data-part]').pluck('data-part')
      expect(order).to eq(%w[structure shapes labels])
    end
  end

  describe 'bonds' do
    it 'keeps the structure in line with the shapes' do
      # C4 has no letters, so its bonds end exactly at the atom.
      expect(line_ends(compose('mixed')).count { |point| be_near(at(3, 2)).matches?(point) }).to be >= 2
    end

    it 'extends a bond to the centre of its shape' do
      ends = line_ends(compose('mixed'))
      expect(ends.count { |point| be_near(at(3, 0)).matches?(point) }).to eq(2)
    end

    it 'extends both lines of a double bond to a small shape' do
      ends = line_ends(compose('mixed')).select { |x, _y| (x - (4.5 * unit)).abs < 0.5 }
      expect(ends.size).to eq(2)
    end

    it 'extends both ends of a bond between two shapes' do
      expect(lines(compose('pure'))).to contain_exactly(contain_exactly(be_near(at(0, 0)), be_near(at(0, -3))))
    end

    it 'puts the arrowhead of a dative bond at the edge of its shape' do
      # From N (0, 0) to the 2x1 shape at (3, 1): the axis enters the shape at x = 2 (y = 2/3).
      ends = line_ends(compose('dative'))
      expect(ends.count { |point| be_near(at(2, 2.0 / 3)).matches?(point) }).to eq(3)
    end

    it 'extends a dashed hydrogen bond to the centre of its shape' do
      expect(line_ends(compose('dative'))).to include(be_near(at(3, 1)))
    end
  end

  describe 'what Indigo adds' do
    it 'removes the reference drawing' do
      # The leftmost atom of the mixed drawing is at x = -1.
      expect(line_ends(compose('mixed')).map(&:first).min).to be >= -1 * unit
    end

    it 'removes the letters of the shapes, the plain R# and the references, and nothing else' do
      before = fixture('mixed.indigo.svg').scan('<use').size
      expect(compose('mixed').xpath('//use').size).to eq(before - 4 - 2)
    end

    it 'shows a plain R# as text at its atom' do
      text = compose('mixed').at_xpath('//text[@data-atom="4"]')
      expect([text.text, text['text-anchor'], text['x'].to_f, text['y'].to_f])
        .to eq(['R#', 'middle', 40.0, 60.0 + (13 * 0.35)])
    end

    it 'adds no cleared areas to a picture without S-groups' do
      expect(compose('mixed').xpath('//path[@fill="#ffffff"]')).to be_empty
    end
  end

  # Made-up N–C–O–C chain with a bead on the last C (atom 4) and a plain R# on N (atom 5); the group holds C and O.
  # With S-groups, Indigo draws the structure inside layers that clear the area behind each letter.
  describe 'drawings with S-groups' do
    let(:raw) { Nokogiri::XML(fixture("#{name}.indigo.svg")).remove_namespaces! }
    let(:doc) { compose(name) }
    # The letters of the bead, the plain R# and the two reference pseudo-atoms.
    let(:removed) { 4 }

    def bracket?(node)
      node['d'].to_s.match?(/\A\s*M \S+ \S+ L \S+ \S+ L \S+ \S+ L \S+ \S+\s*\z/)
    end

    def brackets(svg)
      svg.xpath('//path').count { |node| bracket?(node) }
    end

    def letters(svg)
      svg.xpath('//use[not(ancestor::defs)]').count { |node| node['href'].to_s.include?('glyph') }
    end

    def all_glyphs(svg)
      svg.xpath('//use').count { |node| node['href'].to_s.include?('glyph') }
    end

    def areas(svg)
      svg.xpath('//path[@fill="#ffffff"]')
    end

    %w[sgroup_sru sgroup_dat sgroup_gen sgroup_mul sgroup_mul_ketcher sgroup_mul_ketcher_v3000 sgroup_sup
       sgroup_sup_expanded sgroup_sru_v3000 sgroup_sup_v3000].each do |fixture_name|
      context "with #{fixture_name}" do
        let(:name) { fixture_name }

        it 'draws the bead at its atom and extends its bond to the centre', :aggregate_failures do
          expect(attributes(image(doc, 4), 'x', 'y', 'width', 'height'))
            .to eq([120.0, -(0.866 + 0.5) * unit, 40.0, 40.0].map { |n| n.round(3) })
          expect(line_ends(doc)).to include(be_near(at(3.5, 0.866)))
        end

        it 'draws a picture without layers, filters or masks', :aggregate_failures do
          expect(doc.at_xpath('//g[@data-part="structure"]//path')).to be_present
          expect(doc.xpath('//filter | //mask | //feImage | //*[@filter] | //*[@mask]')).to be_empty
        end

        it 'keeps the brackets, the group text and the letters of the atoms', :aggregate_failures do
          expect(brackets(doc)).to eq(brackets(raw))
          expect(all_glyphs(doc)).to eq(all_glyphs(raw) - removed)
          expect(doc.at_xpath('//text[@data-atom="5"]').text).to eq('R#')
        end

        it 'keeps the cleared area of each letter that is left, white and below the letters', :aggregate_failures do
          expect(areas(doc).size).to eq(letters(raw) - removed)
          nodes = doc.xpath('//path[@fill="#ffffff"] | //use[not(ancestor::defs)]').to_a
          last_area = nodes.rindex { |node| node.name == 'path' }
          expect(nodes[(last_area + 1)..].map(&:name).uniq).to eq(%w[use])
          expect(nodes[(last_area + 1)..].size).to eq(areas(doc).size)
        end

        it 'removes the reference drawing' do
          expect(line_ends(doc).map(&:first).min).to be >= -0.5 * unit
        end
      end
    end

    context 'with a data label further left than the reference atoms' do
      let(:name) { 'sgroup_dat' }

      it 'keeps the label and still finds the reference atoms' do
        label_x = raw.xpath('//defs//use[@x]').map { |node| node['x'].to_f }.min
        expect(doc.xpath('//use').map { |node| node['x'].to_f }).to include(be_within(0.001).of(label_x))
      end
    end

    describe 'when the layers are not as expected' do
      let(:svg) { fixture('sgroup_sru.indigo.svg') }

      def failure(body)
        stub_indigo('sgroup_sru', body: body)
        described_class.render!(fixture('sgroup_sru.mol'))
        nil
      rescue Chemotion::SurfaceCtab::Error => e
        e.message
      end

      it 'fails for a layer of another kind' do
        expect(failure(svg.sub(/<feImage [^>]*result="source"[^>]*>/, ''))).to match(/layer/)
      end

      it 'fails when a layer moves what it holds' do
        moved = svg.sub(/(-mask-1\)">\s*<g transform="translate\()([\d.]+)/) do
          "#{Regexp.last_match(1)}#{Regexp.last_match(2).to_f + 1}"
        end
        expect(failure(moved)).to match(/layer/)
      end

      it 'fails when a removed letter has no cleared area' do
        moved = svg.gsub(/(fill="rgb\(100%, 100%, 100%\)" fill-opacity="1" d=")([^"]*)/) do
          start, path = Regexp.last_match.captures
          start + path.gsub(/([\d.]+) ([\d.]+)/) { "#{Regexp.last_match(1).to_f + 40} #{Regexp.last_match(2)}" }
        end
        expect(failure(moved)).to match(/area/)
      end

      it 'fails when a repeated unit hides a bond to a shape' do
        stub_indigo('sgroup_mul_hidden')
        expect { described_class.render!(fixture('sgroup_mul_hidden.mol')) }
          .to raise_error(Chemotion::SurfaceCtab::Error, /bond/)
      end
    end
  end

  # The same made-up chain with query features: atom lists, query atoms, counts, custom queries, attachment
  # points and a bond with several end points. Indigo draws such a drawing without implicit hydrogens.
  describe 'drawings with query features' do
    let(:raw) { Nokogiri::XML(fixture("#{name}.indigo.svg")).remove_namespaces! }
    let(:doc) { compose(name) }

    def glyphs(svg)
      svg.xpath('//use').count { |node| node['href'].to_s.include?('glyph') }
    end

    %w[query_list query_notlist query_aq query_x_star query_counts query_counts_shape query_smarts
       query_smarts_shape query_apo query_v3000_list query_v3000_notlist query_v3000_counts query_v3000_endpts
       query_v3000_attchord].each do |fixture_name|
      context "with #{fixture_name}" do
        let(:name) { fixture_name }

        it 'draws the bead at its atom and extends its bond to the centre', :aggregate_failures do
          expect(attributes(image(doc, 4), 'x', 'y', 'width', 'height'))
            .to eq([120.0, -(0.866 + 0.5) * unit, 40.0, 40.0].map { |n| n.round(3) })
          expect(line_ends(doc)).to include(be_near(at(3.5, 0.866)))
        end

        it 'keeps the query marks and the letters of the atoms', :aggregate_failures do
          # Left out: the letters of the bead, the plain R# and the two reference pseudo-atoms.
          expect(glyphs(doc)).to eq(glyphs(raw) - 4)
          expect(doc.at_xpath('//text[@data-atom="5"]').text).to eq('R#')
        end

        it 'removes the reference drawing' do
          expect(line_ends(doc).map(&:first).min).to be >= -0.5 * unit
        end
      end
    end

    it 'gives no picture for an atom list that Indigo cannot read' do
      molfile = fixture('query_v3000_notlist.mol').sub('NOT[F,Cl]', 'NOT [F,Cl]')
      expect { described_class.render!(molfile) }.to raise_error(Chemotion::SurfaceCtab::Error)
    end

    it 'gives no picture when Indigo refuses the drawing, as it does with LINKNODE' do
      molfile = fixture('query_v3000_list.mol').sub('M  V30 END BOND', "M  V30 END BOND\nM  V30 LINKNODE 1 3 2 3 2 3 4")
      stub_request(:post, "#{indigo_url}v2/indigo/render").to_return(status: 400, body: '{"error":"not recognized"}')
      expect { described_class.render!(molfile) }.to raise_error(Chemotion::SurfaceCtab::Error, /Indigo/)
    end
  end

  describe 'labels' do
    let(:label) { compose('mixed').at_xpath('//text[@data-label="6"]') }

    it 'draws the text with its formatting, not as JSON', :aggregate_failures do
      spans = label.xpath('tspan').map { |t| [t.text, t['dy'], t['font-size'], t['font-weight']] }
      expect(spans).to eq([['H', nil, nil, nil], ['2', '3', '10px', nil], ['O ', '-3', nil, nil],
                           ['surface', nil, nil, '700']])
    end

    it 'puts it to the right of its shape by default' do
      expect(attributes(label, 'x', 'y')).to eq([1.75 * unit, (4 * unit) + (13 * 0.35)])
    end

    it 'uses a stored position and keeps special characters' do
      text = compose('dative').at_xpath('//text[@data-label="1"]')
      expect([text.text, *attributes(text, 'x', 'y')]).to eq(['A<b>&+', 100.0, -90.0 + (13 * 0.35)])
    end

    it 'leaves out characters that XML does not allow' do
      molfile = fixture('mixed.mol').sub('H2O surface', 'H2O\u0000\u0007 surf')
      stub_indigo('mixed')
      expect(Nokogiri::XML(described_class.render(molfile), &:strict).text).to include('H2O surf')
    end
  end

  describe 'the picture as a whole' do
    %w[mixed pure dative].each do |name|
      it "fits everything into the view box (#{name})", :aggregate_failures do
        doc = compose(name)
        dx, dy = doc.at_xpath('/svg/g')['transform'].scan(/-?[\d.]+/).map(&:to_f)
        _, _, width, height = doc.root['viewBox'].split.map(&:to_f)
        corners = doc.xpath('//image').flat_map do |node|
          x, y, w, h = attributes(node, 'x', 'y', 'width', 'height')
          [[x, y], [x + w, y + h]]
        end
        (corners + line_ends(doc)).each do |x, y|
          expect(x + dx).to be_between(9, width - 9)
          expect(y + dy).to be_between(9, height - 9)
        end
      end
    end

    it 'is the same for the same molfile, apart from the random parts of ids' do
      stub_indigo('mixed')
      pictures = Array.new(2) { described_class.render(fixture('mixed.mol')).gsub(/_[0-9a-f]{8}"/, '"') }
      expect(pictures.uniq.size).to eq(1)
    end

    it 'is well-formed and passes the sanitizer unchanged' do
      svg = compose('dative')
      expect(svg.errors).to be_empty
    end
  end

  describe 'the size asked of Indigo' do
    def requested_length(name)
      lengths = []
      stub_request(:post, "#{indigo_url}v2/indigo/render").to_return do |request|
        lengths << JSON.parse(request.body)['options']['render-bond-length'].floor
        { status: 200, body: fixture("#{name}.indigo.svg") }
      end
      described_class.render(fixture("#{name}.mol"))
      lengths
    end

    it 'gives about 40 px per unit' do
      # (3 + 4 reference bonds) / 5 bonds = 1.4 units
      expect(requested_length('pure')).to eq([56])
    end

    it 'takes into account that Indigo counts an average above 2.5 units as 2.5' do
      stub = stub_request(:post, "#{indigo_url}v2/indigo/render")
             .with { |r| JSON.parse(r.body)['options']['render-bond-length'].floor == 100 }
             .to_return(status: 500)
      described_class.render(fixture('pure.mol').sub('   -3.0000', ' -300.0000'))
      expect(stub).to have_been_requested.at_least_once
    end
  end

  describe '.current?' do
    let(:svg) do
      stub_indigo('mixed')
      described_class.render(fixture('mixed.mol'))
    end

    it 'recognises the picture of the same drawing' do
      expect(described_class.current?(svg, fixture('mixed.mol').sub('  Ketcher', '  Other'))).to be(true)
    end

    it 'does not accept the picture of another drawing' do
      expect(described_class.current?(svg, fixture('pure.mol'))).to be(false)
    end

    it 'reads the key only from the outermost element', :aggregate_failures do
      key = svg[/data-surface-key="[^"]*"/]
      expect(described_class.current?("<svg><svg #{key}/></svg>", fixture('mixed.mol'))).to be(false)
      expect(described_class.current?("<svg><!-- <svg #{key}> --></svg>", fixture('mixed.mol'))).to be(false)
      expect(described_class.current?("<?xml version='1.0'?><!-- > --><svg #{key}/>", fixture('mixed.mol'))).to be(true)
    end

    it 'does not accept a picture without a key, or a drawing that cannot be read', :aggregate_failures do
      expect(described_class.current?('<svg><image/></svg>', fixture('mixed.mol'))).to be(false)
      expect(described_class.current?(svg, 'not a molfile')).to be(false)
      expect(described_class.current?(nil, fixture('mixed.mol'))).to be(false)
    end
  end

  describe 'when there is no reliable picture' do
    def failure(name)
      described_class.render!(fixture("#{name}.mol"))
      nil
    rescue Chemotion::SurfaceCtab::Error => e
      e.message
    end

    it 'fails when Indigo does not answer' do
      stub_request(:post, "#{indigo_url}v2/indigo/render").to_raise(Errno::ECONNREFUSED)
      expect(failure('pure')).to match(/Indigo/)
    end

    it 'never breaks the caller, whatever goes wrong', :aggregate_failures do
      allow(Chemotion::SurfaceTemplates).to receive(:size).and_raise(Errno::ENOENT)
      allow(Rails.logger).to receive(:error)
      expect(described_class.render(fixture('pure.mol'))).to be_nil
      expect(described_class.current?(%(<svg data-surface-key="1-a">), fixture('pure.mol'))).to be(false)
      expect(Rails.logger).to have_received(:error).with(/Surface chemistry picture: Errno::ENOENT/).once
    end

    it 'fails when Indigo is switched off' do
      allow(Rails.configuration.indigo_service).to receive(:disabled?).and_return(true)
      expect(failure('pure')).to match(/Indigo/)
    end

    context 'with many copies of the largest shape' do
      let(:largest) { Chemotion::SurfaceTemplates.ids.max_by { |id| Chemotion::SurfaceTemplates.data_uri(id).size } }
      let(:fitting) { 50_000_000 / Chemotion::SurfaceTemplates.data_uri(largest).size }
      let!(:indigo) { stub_request(:post, "#{indigo_url}v2/indigo/render").to_return(status: 500) }

      def columns(*values, width: 3)
        values.map { |value| value.to_s.rjust(width) }.join
      end

      def chain(count)
        atoms = Array.new(count) { |i| "#{columns("#{i * 3}.0000", '0.0000', '0.0000', width: 10)} R#  0  0" }
        bonds = Array.new(count - 1) { |i| columns(i + 1, i + 2, 1, 0) }
        shapes = Array.new(count) { |i| "#{i}/#{largest}/1.00-1.00" }.join(' ')
        ['', '', '', "#{columns(count, count - 1)}  0  0  0  0  0  0  0  0999 V2000", *atoms, *bonds, 'M  END',
         '> <PolymersList>', shapes, '$$$$'].join("\n")
      end

      it 'still asks Indigo when the embedded shapes take up to 50 MB', :aggregate_failures do
        expect { described_class.render!(chain(fitting)) }.to raise_error(Chemotion::SurfaceCtab::Error, /Indigo/)
        expect(indigo).to have_been_requested.at_least_once
      end

      it 'fails without asking Indigo when they would take more', :aggregate_failures do
        expect { described_class.render!(chain(fitting + 1)) }
          .to raise_error(Chemotion::SurfaceCtab::Error, /too large/)
        expect(indigo).not_to have_been_requested
      end
    end

    it 'fails when the reference triangle is distorted' do
      svg = fixture('pure.indigo.svg')
      node = Nokogiri::XML(svg).remove_namespaces!.xpath('//path[@transform]').to_a.last(3).first['d']
      moved = node.sub(/M (\S+)/) { "M #{Regexp.last_match(1).to_f - 0.2}" }
      stub_indigo('pure', body: svg.sub(node, moved))
      expect(failure('pure')).to match(/reference/)
    end

    [-1, -0.3, 1].each do |shift|
      it "fails when the letter of a shape is #{shift} px from where it should be" do
        svg = fixture('pure.indigo.svg')
        # The rightmost letter belongs to the shape at (6, 0).
        x_pos = svg.scan(/<use [^>]*x="([\d.]+)"/).flatten.max_by(&:to_f)
        stub_indigo('pure', body: svg.sub(%(x="#{x_pos}"), %(x="#{x_pos.to_f + shift}")))
        expect(failure('pure')).to match(/atom 2/)
      end
    end

    it 'returns nil from render and logs why', :aggregate_failures do
      allow(Rails.logger).to receive(:error)
      stub_indigo('pure', body: '', status: 500)
      expect(described_class.render(fixture('pure.mol'))).to be_nil
      expect(Rails.logger).to have_received(:error).with(/surface chemistry/i).at_least(:once)
    end
  end
end
