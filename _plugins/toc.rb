# Builds each page's table of contents from its headings. Put this where the list should go:
#
#   <nav class="toc" aria-label="Contents"></nav>
#
# Every heading (h2-h6) with an id is listed; Markdown headings always have one, headings
# typed as HTML (e.g. in a toggle's <summary>) only if you give them one. To adjust an entry,
# add to the line under the heading (or to the HTML tag):
#
#   {: #some-id .no_toc}                 leave this heading out
#   {: #some-id data-toc="Short name"}   list it under a different name
#
# Anything else with an id and data-toc (e.g. a callout) is listed too, one level below the
# heading before it. A list written by hand inside the <nav> is kept, after the built one.

module TableOfContents
  NAV = %r{(<nav\b[^>]*\bclass="toc"[^>]*>)(.*?)(</nav>)}m
  ENTRY = %r{<h([2-6])\b([^>]*)>(.*?)</h\1>|<[a-z][a-z0-9]*\b([^>]*\bdata-toc="[^>]*)>}m

  def self.attribute(attributes, name)
    attributes[/(?:\A|\s)#{name}="([^"]*)"/, 1]
  end

  def self.entries(html)
    heading_level = 1
    html.scan(ENTRY).filter_map do |h, h_attributes, inner, other_attributes|
      attributes = h_attributes || other_attributes
      id = attribute(attributes, "id")
      classes = attribute(attributes, "class").to_s.split
      next if id.nil? || classes.include?("no_toc")

      if h
        level = h.to_i
        level = 3 if level == 2 && classes.include?("db-card-title") # a card sits inside a section
        heading_level = level
      else
        level = heading_level + 1
      end
      text = attribute(attributes, "data-toc") || inner.gsub(/<[^>]+>/, "").gsub(/\s+/, " ").strip
      [level, id, text]
    end
  end

  def self.list(entries)
    out = +""
    open_levels = []
    entries.each do |level, id, text|
      while open_levels.size > 1 && level < open_levels.last
        break if level > open_levels[-2]   # e.g. h2, h4, h3: keep the h3 beside the h4
        out << "</li></ul>"
        open_levels.pop
      end
      if open_levels.empty? || level > open_levels.last
        out << "<ul>"
        open_levels << level
      else
        out << "</li>"
        open_levels[-1] = level
      end
      out << %(<li><a href="##{id}">#{text}</a>)
    end
    out << "</li></ul>" * open_levels.size
  end

  def self.fill(html)
    return html unless html =~ NAV

    items = entries(html)
    html.sub(NAV) { "#{$1}\n#{list(items)}\n#{$2.strip}\n#{$3}" }
  end
end

Jekyll::Hooks.register [:documents, :pages], :post_convert do |doc|
  doc.content = TableOfContents.fill(doc.content) if doc.content&.include?('class="toc"')
end
