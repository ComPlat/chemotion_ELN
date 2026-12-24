# frozen_string_literal: true

module Chemotion
  # A surface chemistry drawing: which atoms are shapes, with their template, size and label. It follows the
  # rules of the surface chemistry editor, so both show the same drawing:
  # - A SurfaceChemistry block that matches the connection table decides sizes and labels.
  # - Otherwise PolymersList gives templates and sizes, and TextNode gives the labels.
  # - Entries belong to the atom they name. Only a drawing without real atoms is paired by order instead.
  class SurfaceDrawing
    Error = Chemotion::SurfaceCtab::Error

    Shape = Struct.new(:atom, :x, :y, :template_id, :height, :width, :label, keyword_init: true)
    # A bond with a shape at one end or both. dative: an arrow from +from+ to +to+.
    Bond = Struct.new(:from, :to, :dative)
    Entry = Struct.new(:atom, :template_id, :dimensions, :full, keyword_init: true)

    BEAD = 95
    SURFACE = 96
    DATIVE = 9
    LABEL_GAP = 0.25
    # Sizes and label positions outside these limits (in units) would be invisible or an endless picture.
    MIN = 0.001
    MAX = 1_000
    SIZE = /\A(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\z/.freeze

    attr_reader :shapes, :locked, :bonds

    delegate :atoms, :reference, :mean_bond_length, :repeated_units?, to: :@ctab

    # @param molfile [String]
    # @raise [Error] if the drawing cannot be read without guessing
    def initialize(molfile)
      @lines = Chemotion::MolfilePolymerSupport.to_utf8(molfile).gsub(/\r\n?/, "\n").split("\n").map(&:rstrip)
      @ctab = Chemotion::SurfaceCtab.read(@lines)
      @placeholders = atoms.each_index.select { |i| Chemotion::SurfaceCtab.placeholder?(atoms[i].symbol) }
      @mixed = @placeholders.size < atoms.size
      read_shapes(Chemotion::MolfilePolymerSupport.polymers_list_payload(@lines.join("\n")).split)
    end

    # @return [String] the molfile to render with Indigo
    def render_ctab
      @render_ctab ||= @ctab.render(shapes.map(&:atom) + locked)
    end

    # @return [String] a digest of everything that decides what the picture looks like
    def key
      content = shapes.map { |s| [*s.to_h.except(:label).values, s.label&.runs, s.label&.dx, s.label&.dy] }
      Digest::SHA256.hexdigest([render_ctab, locked, content].to_json)
    end

    private

    def read_shapes(tokens)
      block = surface_chemistry
      by_atom, by_order = assign(tokens.map { |token| parse_entry(token) })
      shape_atoms = find_shape_atoms(by_atom, block)
      read_bonds(shape_atoms)
      @locked = locked_atoms(shape_atoms)
      return @shapes = block_shapes(block) if matches?(block, shape_atoms)
      raise Error, 'PolymersList does not match the atoms' if @mixed && by_order

      @shapes = entry_shapes(shape_atoms, by_atom)
    end

    # Without real atoms, every placeholder is a shape. Otherwise, only those that a list names.
    def find_shape_atoms(by_atom, block)
      return @placeholders unless @mixed

      named = hashes(block['shapes']).pluck('atom').to_set.merge(by_atom.keys)
      @placeholders.select { |atom| named.include?(atom) }
    end

    def read_bonds(shape_atoms)
      shape_set = shape_atoms.to_set
      @bond_indices = @ctab.bonds.each_index.select do |i|
        shape_set.include?(@ctab.bonds[i].from) || shape_set.include?(@ctab.bonds[i].to)
      end
      @bonds = @ctab.bonds.values_at(*@bond_indices).map { |b| Bond.new(b.from, b.to, b.type == DATIVE) }
    end

    def locked_atoms(shape_atoms)
      return [] unless @mixed

      (@placeholders - shape_atoms - @ctab.rgroups).select { |i| atoms[i].symbol == 'R#' }
    end

    # --- PolymersList ---

    # "0/95/1.00-2.00" (atom/template/height-width), or the short forms: "0" is a bead, "0s" a surface and
    # "0s/1.00-2.00" a surface with its size. Chemotion's Ketcher reads them in the same way.
    def parse_entry(token)
      name, template, size = token.split('/')
      raise Error, 'unreadable PolymersList' unless name

      atom = name[/\A\d+/]&.to_i
      if token.include?('s')
        # "5s/1.00-2.00" is how Ketcher saves a surface on atom 5, so it names its atom like the long form.
        return Entry.new(atom: atom, template_id: SURFACE, dimensions: parse_size(template),
                         full: name.match?(/\A\d+s\z/) && !template.nil?)
      end
      return Entry.new(atom: atom, template_id: BEAD) unless template

      Entry.new(atom: atom, template_id: template.to_i, dimensions: parse_size(size), full: name.match?(/\A\d+\z/))
    end

    def parse_size(text)
      SIZE.match(text.to_s)&.captures&.map(&:to_f)
    end

    # @return [Array(Hash, Boolean)] the entry of each atom, and whether an entry names another atom than its own
    def assign(entries)
      raise Error, 'PolymersList has more entries than shapes' if entries.size > @placeholders.size

      by_atom = indexed?(entries) ? entries.index_by(&:atom).slice(*@placeholders) : {}
      pairs = pair_by_order(@placeholders - by_atom.keys, entries - by_atom.values)
      [by_atom.merge(pairs), pairs.any? { |atom, entry| entry.atom != atom }]
    end

    def pair_by_order(atoms_left, entries)
      entries = entries.sort_by(&:atom) if indexed?(entries)
      atoms_left.zip(entries).select(&:last).to_h
    end

    def indexed?(entries)
      entries.all?(&:full) && entries.map(&:atom).uniq.size == entries.size
    end

    def entry_shapes(shape_atoms, by_atom)
      labels = text_node_labels
      shape_atoms.each_with_index.map do |atom, i|
        entry = by_atom[atom]
        raise Error, "no template for atom #{atom + 1}" if entry.nil? && @mixed

        entry ||= Entry.new(template_id: BEAD)
        height, width = entry.dimensions || Chemotion::SurfaceTemplates.size(entry.template_id)
        build_shape(atom, entry.template_id, height, width, beside(labels[i], width))
      end
    end

    # @return [SurfaceLabel, nil] a label without a stored position: to the right of its shape
    def beside(runs, width)
      Chemotion::SurfaceLabel.new(runs, (width / 2) + LABEL_GAP, 0) if runs.present? && width
    end

    def build_shape(atom, template_id, height, width, label)
      raise Error, "unknown template #{template_id}" unless Chemotion::SurfaceTemplates.size(template_id)
      raise Error, "shape #{atom + 1} has no usable size" unless [height, width].all? { |n| n&.between?(MIN, MAX) }
      raise Error, "label of shape #{atom + 1} is out of range" unless in_range?(label)

      Shape.new(atom: atom, x: atoms[atom].x, y: atoms[atom].y, template_id: template_id,
                height: height, width: width, label: label)
    end

    def in_range?(label)
      label.nil? || [label.dx, label.dy].all? { |n| n.abs <= MAX }
    end

    # --- TextNode ---

    # @return [Hash{Integer => Array<Hash>}] the label runs by shape, counted among the shapes
    def text_node_labels
      data_block('TextNode').filter_map { |line| Chemotion::SurfaceLabel.parse_text_node(line) }.to_h
    end

    def data_block(name)
      from = @lines.index("> <#{name}>")
      return [] unless from

      @lines[(from + 1)..].take_while { |l| !l.start_with?('> <', '$$$$') && !l.match?(/\AM\s+END/) }.compact_blank
    end

    # --- SurfaceChemistry ---

    def surface_chemistry
      block = JSON.parse(data_block('SurfaceChemistry').first.to_s)
      block.is_a?(Hash) && block['v'] == 2 ? block : {}
    rescue JSON::ParserError
      {}
    end

    def hashes(items)
      items.is_a?(Array) ? items.grep(Hash) : []
    end

    # The block must list exactly the shapes and the bonds to them, both in file order.
    def matches?(block, shape_atoms)
      shapes = block['shapes']
      shapes.is_a?(Array) && shapes.all? { |shape| valid_shape?(shape) } && shapes.pluck('atom') == shape_atoms &&
        hashes(block['bonds']).pluck('bond') == @bond_indices
    end

    def valid_shape?(shape)
      shape.is_a?(Hash) && shape['template'].is_a?(Integer) && valid_size?(shape) &&
        (shape['label'].nil? || valid_label?(shape['label']))
    end

    def valid_size?(shape)
      shape.values_at('h', 'w').all? { |n| n.is_a?(Numeric) && n.positive? }
    end

    def valid_label?(label)
      label.is_a?(Hash) && label['text'].is_a?(String) &&
        label.values_at('dx', 'dy').all?(Numeric) &&
        (label['runs'].nil? || (label['runs'].is_a?(Array) && label['runs'].all? { |r| valid_run?(r) }))
    end

    def valid_run?(run)
      run.is_a?(Hash) && run['t'].is_a?(String)
    end

    def block_shapes(block)
      block['shapes'].map do |shape|
        atom, template_id, height, width = shape.values_at('atom', 'template', 'h', 'w')
        build_shape(atom, template_id, height.to_f, width.to_f, block_label(shape['label']))
      end
    end

    def block_label(label)
      runs = label ? Chemotion::SurfaceLabel.block_runs(label) : []
      Chemotion::SurfaceLabel.new(runs, *label.values_at('dx', 'dy')) if runs.any?
    end
  end
end
