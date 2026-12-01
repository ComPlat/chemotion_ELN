# frozen_string_literal: true

module Chemotion
  class SurfaceCtabV2000 < Chemotion::SurfaceCtab
    LIMIT = 999
    # Entries of these property lines on a replaced atom describe a shape, not chemistry.
    ATOM_PROPERTY = /\AM  (?:CHG|RAD|ISO|RGP)/.freeze

    private

    def read
      read_rows
      @atoms = @atom_rows.map { |row| read_atom(row) }
      @bonds = @bond_rows.map { |row| read_bond(row) }
      @rgroups = @properties.grep(/\AM  RGP/).flat_map { |line| property_pairs(line).map(&:first) }
    end

    def read_rows
      counts = @lines[@start]
      @atom_rows = rows(@start + 1, integer(counts[0, 3]))
      @bond_rows = rows(@start + 1 + @atom_rows.size, integer(counts[3, 3]))
      @properties = @lines[(@start + 1 + @atom_rows.size + @bond_rows.size)..]
    end

    def read_atom(row)
      Atom.new(number(row[0, 10]), number(row[10, 10]), row[31, 3].to_s.strip)
    end

    def read_bond(row)
      Bond.new(integer(row[0, 3]) - 1, integer(row[3, 3]) - 1, integer(row[6, 3]))
    end

    def rows(from, count)
      found = count.negative? ? [] : @lines[from, count].to_a
      found.size == count ? found : raise(Error, 'missing atom or bond rows')
    end

    # @return [Array<Array(Integer, Integer)>] [0-based atom, value] of a property line
    def property_pairs(line)
      values = line[9..].to_s.split.map { |text| integer(text) }
      raise Error, 'unreadable property line' if values.size.odd?

      values.each_slice(2).map { |atom, value| [atom - 1, value] }
    end

    def render_rows(replaced)
      [counts_line, *atom_rows(replaced), *@bond_rows, *reference_bond_rows, *properties(replaced)]
    end

    def counts_line
      counts = [atoms.size + REFERENCE.size, bonds.size + REFERENCE_BONDS.size]
      raise Error, 'too many atoms or bonds' if counts.max > LIMIT

      counts.map { |count| count.to_s.rjust(3) }.join + @lines[@start][6..]
    end

    def atom_rows(replaced)
      rows = @atom_rows.each_with_index.map do |row, i|
        replaced.include?(i) ? atom_row(row[0, 30], PSEUDO_ATOM) : row
      end
      rows + reference.zip(REFERENCE).map { |(x, y), (_, _, symbol)| atom_row(coordinates(x, y), symbol) }
    end

    def reference_bond_rows
      first = atoms.size + 1
      REFERENCE_BONDS.map { |from, to| format('%<from>3d%<to>3d  1  0', from: first + from, to: first + to) }
    end

    def coordinates(x_pos, y_pos)
      format('%<x>10.4f%<y>10.4f    0.0000', x: x_pos, y: y_pos)
    end

    def atom_row(position, symbol)
      "#{position.ljust(30)} #{symbol.ljust(3)} 0#{'  0' * 11}"
    end

    # Leaves out the aliases of replaced atoms, and empty ones: IndigoService removes blank lines, so Indigo
    # would read the next line (such as the charges) as the text of the alias.
    def properties(replaced)
      skip_text = false
      @properties.each_with_index.filter_map do |line, i|
        next skip_text = false if skip_text

        alias_atom = line[/\AA\s+(\d+)/, 1]
        skip_text = alias_atom && (replaced.include?(alias_atom.to_i - 1) || @properties[i + 1].blank?)
        next if skip_text

        line.match?(ATOM_PROPERTY) ? without_atoms(line, replaced) : line
      end
    end

    def without_atoms(line, replaced)
      pairs = property_pairs(line).reject { |pair| replaced.include?(pair.first) }
      return if pairs.empty?

      line[0, 6] + format('%3d', pairs.size) + pairs.map { |a, v| format('%<a>4d%<v>4d', a: a + 1, v: v) }.join
    end
  end
end
