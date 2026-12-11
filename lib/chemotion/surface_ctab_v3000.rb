# frozen_string_literal: true

module Chemotion
  class SurfaceCtabV3000 < Chemotion::SurfaceCtab
    PREFIX = 'M  V30 '

    private

    def read
      read_rows
      @atom_index = @atom_rows.each_with_index.to_h { |row, i| [row.split[0], i] }
      @atoms = @atom_rows.map { |row| read_atom(row) }
      @bonds = @bond_rows.map { |row| read_bond(row, @atom_index) }
      @rgroups = @atom_rows.each_index.select { |i| @atom_rows[i].include?('RGROUPS=') }
    end

    def read_rows
      @rows = join_continued(@lines[(@start + 1)..].select { |line| line.start_with?(PREFIX) })
      @atom_range = block('ATOM') || raise(Error, 'no atom block')
      @bond_range = block('BOND') || (0...0)
      @atom_rows = @rows[@atom_range]
      @bond_rows = @rows[@bond_range]
    end

    def read_atom(row)
      _id, symbol, x, y = row.split
      Atom.new(number(x), number(y), symbol.to_s)
    end

    def read_bond(row, index)
      _id, type, from, to = row.split
      Bond.new(index[from], index[to], integer(type))
    end

    # A row that ends with "-" goes on in the next row.
    def join_continued(rows)
      rows.each_with_object([]) do |row, joined|
        text = row.delete_prefix(PREFIX)
        if joined.last&.end_with?('-')
          joined[-1] = joined[-1].chomp('-') + text
        else
          joined << text
        end
      end
    end

    # @return [Range, nil] where the rows of a block are. A second one would belong to another structure.
    def block(name)
      raise Error, "more than one #{name} block" if @rows.count("BEGIN #{name}") > 1

      from = @rows.index("BEGIN #{name}")
      to = @rows.index("END #{name}")
      (from + 1)...to if from && to && from < to
    end

    def render_rows(replaced)
      rows = @rows.each_with_index.flat_map do |row, i|
        @atom_range.cover?(i) || @bond_range.cover?(i) ? [] : render_row(row, replaced)
      end
      [@lines[@start], *expanded_superatoms(rows).map { |row| PREFIX + row }]
    end

    def sgroup_types
      sgroup_rows.map { |row| row.split[1] }
    end

    # @return [Array<Integer>] the atoms of each MUL group that are not its parent atoms
    def repeated_unit_copies
      sgroup_rows.select { |row| row.split[1] == 'MUL' }.flat_map do |row|
        atom_list(row, 'ATOMS') - atom_list(row, 'PATOMS')
      end
    end

    # @return [Array<Integer>] 0-based atoms of a list such as ATOMS=(2 4 7); its first number is the count
    def atom_list(row, name)
      ids = row[/(?:\A|\s)#{name}=\(([^)]*)\)/, 1].to_s.split.drop(1)
      ids.map { |id| @atom_index[id] || raise(Error, 'S-group of a missing atom') }
    end

    def sgroup_rows
      inside = false
      @rows.select do |row|
        inside = row == 'BEGIN SGROUP' || (inside && row != 'END SGROUP')
        inside && row != 'BEGIN SGROUP'
      end
    end

    # A collapsed superatom is drawn as its label alone, without the atoms that shapes can be bonded to. So
    # Indigo is asked to show every superatom expanded; the molfile itself is not changed.
    def expanded_superatoms(rows)
      inside = false
      rows.map do |row|
        inside = row == 'BEGIN SGROUP' || (inside && row != 'END SGROUP')
        collapsed = inside && row.match?(/\A\d+ SUP /) && row.gsub(/"[^"]*"/, '').exclude?(' ESTATE=')
        collapsed ? "#{row} ESTATE=E" : row
      end
    end

    def render_row(row, replaced)
      case row
      when /\ACOUNTS / then [counts_row(row)]
      when 'BEGIN ATOM' then [row, *atom_rows(replaced)]
      when 'BEGIN BOND' then [row, *bond_rows]
      when 'END ATOM' then @rows.include?('BEGIN BOND') ? [row] : [row, 'BEGIN BOND', *bond_rows, 'END BOND']
      else [row]
      end
    end

    def counts_row(row)
      _, _, _, *rest = row.split
      ['COUNTS', atoms.size + REFERENCE.size, bonds.size + REFERENCE_BONDS.size, *rest].join(' ')
    end

    def first_free(rows)
      rows.map { |row| row.split[0].to_i }.max.to_i + 1
    end

    def atom_rows(replaced)
      free = first_free(@atom_rows)
      kept = @atom_rows.each_with_index.map do |row, i|
        id, _symbol, x, y, z = row.split
        replaced.include?(i) ? [id, PSEUDO_ATOM, x, y, z, 0].join(' ') : row
      end
      kept + reference.zip(REFERENCE).each_with_index.map do |((x, y), (_, _, symbol)), i|
        format('%<id>d %<s>s %<x>.4f %<y>.4f 0 0', id: free + i, s: symbol, x: x, y: y)
      end
    end

    def bond_rows
      atom = first_free(@atom_rows)
      free = first_free(@bond_rows)
      @bond_rows + REFERENCE_BONDS.each_with_index.map { |(a, b), i| "#{free + i} 1 #{atom + a} #{atom + b}" }
    end
  end
end
