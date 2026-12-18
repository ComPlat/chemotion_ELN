# frozen_string_literal: true

module Chemotion
  # The connection table of a surface chemistry molfile, and the version of it that is sent to Indigo. .read
  # returns a SurfaceCtabV2000 or a SurfaceCtabV3000. Atom and bond indices are 0-based positions in the file.
  # Anything that cannot be read raises Error, because a guess would end up as a wrong picture.
  class SurfaceCtab
    class Error < StandardError; end

    Atom = Struct.new(:x, :y, :symbol)
    Bond = Struct.new(:from, :to, :type)

    COUNTS = /\A[\s\d]*\bV([23])000\s*\z/.freeze
    PLACEHOLDER = /\A(?:R#?|R\d+|AH?|QH?|\*|Pol|Mod)?\z/.freeze
    # A pseudo-atom keeps the hydrogens and charges of its neighbours right, as R# does, but Indigo adds
    # numbered circles to an R# with several bonds and never to a pseudo-atom.
    PSEUDO_ATOM = 'Z'
    MAX_COORDINATE = 9_000

    # Added left of the drawing:
    # - An equilateral triangle (side 1) of carbon atoms. Its corners give the exact position and scale of the
    #   rendered picture.
    # - Two pseudo-atoms, one bonded to the triangle and one alone. Indigo shifts the glyph of an atom a little,
    #   depending on the side its neighbours are on, and these two show both positions.
    REFERENCE = [[-7.0, 0.0, 'C'], [-6.0, 0.0, 'C'], [-6.5, Math.sqrt(3) / 2, 'C'],
                 [-8.0, 0.0, PSEUDO_ATOM], [-10.0, 0.0, PSEUDO_ATOM]].freeze
    REFERENCE_BONDS = [[0, 1], [1, 2], [2, 0], [3, 0]].freeze

    attr_reader :atoms, :bonds, :rgroups

    # @param lines [Array<String>] the molfile without line ends
    def self.read(lines)
      start = [3, 2, 4].find { |i| COUNTS.match?(lines[i].to_s) }
      raise Error, 'no V2000/V3000 counts line' unless start

      v3000 = COUNTS.match(lines[start])[1] == '3'
      (v3000 ? Chemotion::SurfaceCtabV3000 : Chemotion::SurfaceCtabV2000).new(lines, start)
    end

    # @param start [Integer] the index of the counts line
    def initialize(lines, start)
      @start = start
      @lines = ctab_lines(lines)
      read
      check
    end

    def self.placeholder?(symbol)
      PLACEHOLDER.match?(symbol)
    end

    # @return [Array<Array(Float, Float)>] the positions of the REFERENCE atoms for this drawing
    def reference
      left = atoms.map(&:x).min
      bottom = atoms.map(&:y).min
      REFERENCE.map { |x, y, _symbol| [left + x, bottom + y] }
    end

    # Whether a group shows repeated units only once (MUL): Indigo leaves out the atoms and bonds of the copies.
    def repeated_units?
      sgroup_types.include?('MUL')
    end

    # Mean length of all rendered bonds, reference bonds included: Indigo scales the picture by it.
    def mean_bond_length
      lengths = bond_lengths
      (lengths.sum + REFERENCE_BONDS.size) / (lengths.size + REFERENCE_BONDS.size)
    end

    # @param replaced [Array<Integer>] atoms to send as pseudo-atoms
    # @return [String] the molfile for Indigo: no header text, no data blocks, with the reference atoms
    def render(replaced)
      ['', '', '', *render_rows(replaced.to_set), 'M  END', ''].join("\n")
    end

    private

    # The lines up to M  END. Older files have data blocks before M  END; such a block ends at the next
    # property line.
    def ctab_lines(lines)
      data = false
      lines.take_while { |line| !end_of_ctab?(line) }.reject.with_index do |line, i|
        data = i > @start && data_line?(line, data)
      end
    end

    def end_of_ctab?(line)
      line.match?(/\AM\s+END/) || line.start_with?('$$$$')
    end

    def data_line?(line, after_data)
      line.start_with?('>') || (after_data && !line.match?(/\A(?:M  |[AGV]\s+\d)/))
    end

    def check
      check_atoms
      check_bonds
    end

    def check_atoms
      raise Error, 'no atoms' if atoms.empty?
      raise Error, 'coordinates out of range' if atoms.flat_map { |a| [a.x, a.y] }.any? { |c| c.abs > MAX_COORDINATE }
    end

    def check_bonds
      raise Error, 'bond to a missing atom' unless bonds.flat_map { |b| [b.from, b.to] }.all? { |i| atom?(i) }

      # Indigo moves the atoms of a drawing that has such a bond.
      raise Error, 'bond without a length' if bond_lengths.values_at(*drawn_bonds).any?(&:zero?)
    end

    # Ketcher saves each copy of a repeated unit (MUL) on top of the unit itself. Indigo does not draw the
    # copies and moves nothing for them.
    # @return [Array<Integer>] the bonds that touch no such copy
    def drawn_bonds
      copies = repeated_unit_copies.to_set
      bonds.each_index.reject { |i| copies.include?(bonds[i].from) || copies.include?(bonds[i].to) }
    end

    def bond_lengths
      bonds.map { |b| Math.hypot(atoms[b.from].x - atoms[b.to].x, atoms[b.from].y - atoms[b.to].y) }
    end

    def atom?(index)
      index&.between?(0, atoms.size - 1)
    end

    def number(text)
      value = Float(text.to_s.strip, exception: false)
      value&.finite? ? value : raise(Error, 'unreadable coordinates')
    end

    def integer(text)
      Integer(text.to_s.strip, 10, exception: false) || raise(Error, 'unreadable atom or bond row')
    end
  end
end
